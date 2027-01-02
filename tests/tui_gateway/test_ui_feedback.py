"""`/ui` feedback parsing, target resolution and replies (ADR-0003).

The store's ``feedback`` repository is faked here: these tests pin the command's contract, not
SQLite. The table and its verbs come from the protocol (``persistence/gateway/feedback.py``).
"""
import contextlib
import threading

import pytest

from persistence.gateway.feedback import FeedbackEntry, ModelFeedback
from tui_gateway.turn_claim import TurnClaim
from tui_gateway.ui_feedback import (
    NO_ANSWER_TEXT,
    USAGE_TEXT,
    last_answer,
    parse_ui_command,
    reply_target,
    ui_feedback_body,
)


class FakeFeedback:
    """The ``feedback`` repository, recording what the command asked of it."""

    def __init__(self):
        self.records = []
        self.undos = 0
        self.calls = []
        self.stored = []

    def record(self, session_id, *, verdict, tag=None, message_id=None, answer_index=None, model=None, now=None,
               target_index=None, note=None):
        self.records.append({
            "session_id": session_id,
            "verdict": verdict,
            "tag": tag,
            "message_id": message_id,
            "answer_index": answer_index,
            "model": model,
            "target_index": target_index,
            "note": note,
        })

    def undo_last(self, session_id):
        self.undos += 1
        return True

    def tally(self, session_id, *, since):
        self.calls.append(("tally", session_id))
        return (ModelFeedback(model="m1", ok=1, bad=1),)

    def top_tags(self, session_id, *, since, limit):
        self.calls.append(("top_tags", session_id))
        return (("layout", 1),)

    def recent(self, session_id, *, limit):
        self.calls.append(("recent", session_id))
        return tuple(self.stored[:limit])


def opener(feedback):
    @contextlib.contextmanager
    def _open(_session):
        yield type("Store", (), {"feedback": feedback})()
    return _open

@pytest.mark.parametrize("text,expected", [
    ("/ui ok - jawabannya pas", ("ok", None)),
    ("/ui ok please", ("help", None)),
    ("/ui bad gambar - foto ketiga blur", ("bad", "gambar")),
    ("/ui bad LAYOUT - header nutupin tabel", ("bad", "layout")),
    ("/ui undo", ("undo", None)),
    ("/ui stats", ("stats", None)),
    ("/ui list", ("list", None)),
    ("/ui", ("help", None)),
    ("/ui nope", ("help", None)),
    ("  /ui ok - rapi  ", ("ok", None)),
])
def test_parse_ui_command(text, expected):
    assert parse_ui_command(text) == expected


@pytest.mark.parametrize("text", ["", "ui ok", "/uitest", "hello /ui ok", None, 42])
def test_parse_ignores_non_commands(text):
    assert parse_ui_command(text) is None


def test_reply_target_prefers_message_id_then_row_id():
    assert reply_target({"reply_to": {"message_id": "m-1", "row_id": 7}}) == {"message_id": "m-1"}
    assert reply_target({"reply_to": {"row_id": 7}}) == {"message_id": None, "row_id": 7}


def test_reply_target_ignores_an_excerpt_only_reply():
    # normalize_reply_to would drop this object; the id must still be readable if it is there.
    assert reply_target({"reply_to": {"excerpt": "why?"}}) is None
    assert reply_target({"reply_to": "m-1"}) is None
    assert reply_target({}) is None


def test_last_answer_counts_assistant_turns():
    history = [
        {"role": "user", "content": "a"},
        {"role": "assistant", "content": "b", "model": "m"},
        {"role": "user", "content": "c"},
        {"role": "assistant", "content": "d", "row_id": 12},
    ]
    assert last_answer(history) == {"answer_index": 2, "message_id": "12", "model": None}
    assert last_answer([{"role": "user"}]) is None
    assert last_answer(None) is None


def test_ok_writes_one_row_against_the_replied_message():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui ok - tabelnya kebaca", "s1", {"reply_to": {"message_id": "m-1"}},
                            {"history": []}, db_opener=opener(feedback))
    assert body["action"] == "ok"
    assert body["text"] == "feedback sent · ok"
    assert body["note"] == "tabelnya kebaca"
    assert feedback.records == [{
        "session_id": "s1",
        "verdict": "ok",
        "tag": None,
        "message_id": "m-1",
        "answer_index": None,
        "model": None,
        "target_index": None,
        "note": "tabelnya kebaca",
    }]


def test_bad_with_tag_records_the_tag():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui bad lambat - render 4 detik", "s1", {"reply_to": {"message_id": "m-1"}},
                            {"history": []}, db_opener=opener(feedback))
    assert body["text"] == "feedback sent · bad/lambat"
    assert feedback.records[0]["tag"] == "lambat"
    assert feedback.records[0]["note"] == "render 4 detik"
    assert feedback.records[0]["verdict"] == "bad"


def test_unknown_tag_answers_usage_and_writes_nothing():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui bad warna", "s1", {}, {"history": []}, db_opener=opener(feedback))
    assert body == {"action": "help", "text": USAGE_TEXT}
    assert feedback.records == []


def test_no_answer_anywhere_writes_nothing():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui ok - apa saja", "s1", {}, {"history": [{"role": "user"}]},
                            db_opener=opener(feedback))
    assert body == {"action": "ok", "text": NO_ANSWER_TEXT}
    assert feedback.records == []


def test_falls_back_to_the_last_answer_without_a_reply():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui ok - bagus", "s1", {},
                            {"history": [{"role": "assistant", "row_id": 3, "model": "m1"}]},
                            db_opener=opener(feedback))
    assert body["action"] == "ok"
    assert feedback.records[0]["message_id"] == "3"
    assert feedback.records[0]["answer_index"] == 1
    assert feedback.records[0]["model"] == "m1"


def test_undo_reports_whether_anything_was_removed():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui undo", "s1", {}, {"history": []}, db_opener=opener(feedback))
    assert body == {"action": "undo", "removed": True, "text": "feedback terakhir dihapus"}
    assert feedback.undos == 1


def test_stats_and_list_answer_a_line():
    feedback = FakeFeedback()
    for command in ("/ui stats", "/ui list"):
        body = ui_feedback_body(command, "s1", {}, {"history": []}, db_opener=opener(feedback))
        assert body["action"] in ("stats", "list")
        assert isinstance(body["text"], str) and body["text"]
    # stats reads the per-model tally and the top tags; list reads one page.
    assert [name for name, _ in feedback.calls] == ["tally", "top_tags", "recent"]


def test_a_normal_message_is_not_a_command():
    feedback = FakeFeedback()
    assert ui_feedback_body("halo", "s1", {}, {"history": []}, db_opener=opener(feedback)) is None
    assert feedback.records == [] and feedback.calls == []


# ─── target index, note, status and owner ────────────────────────────────────────────────────────

from persistence.gateway.feedback import FeedbackEntry
from tui_gateway.ui_feedback import (
    NOTE_MAX_CHARS,
    parse_ui_feedback,
    ui_feedback_body as _body,
)


class RicherFeedback(FakeFeedback):
    """The same repository, carrying the fields a row has once it has a status and a note."""

    def __init__(self, rows=()):
        super().__init__()
        self.rows = list(rows)

    def record(self, session_id, *, verdict, tag=None, message_id=None, answer_index=None, target_index=None,
               model=None, note=None, now=None):
        self.records.append({
            "session_id": session_id,
            "verdict": verdict,
            "tag": tag,
            "message_id": message_id,
            "answer_index": answer_index,
            "target_index": target_index,
            "model": model,
            "note": note,
        })

    def recent(self, session_id, *, limit):
        self.calls.append(("recent", session_id))
        return tuple(self.rows[:limit])


@pytest.mark.parametrize("text,action,tag,index,note", [
    ("/ui ok - jawabannya jelas", "ok", None, None, "jawabannya jelas"),
    ("/ui bad gambar - foto ketiga blur", "bad", "gambar", None, "foto ketiga blur"),
    ("/ui bad gambar 3 - foto ketiga blur", "bad", "gambar", 3, "foto ketiga blur"),
    ("/ui bad layout - header nutupin tabel", "bad", "layout", None, "header nutupin tabel"),
    ("/ui bad gambar 3 - foto ketiga blur - masih kebaca", "bad", "gambar", 3, "foto ketiga blur - masih kebaca"),
    ("/ui bad gambar 0 - blur", "help", None, None, None),
    ("/ui bad warna - tidak masuk akal", "bad", "warna", None, "tidak masuk akal"),
    ("/ui bad gambar foto blur", "help", None, None, None),
    ("/ui", "help", None, None, None),
    ("/ui stats", "stats", None, None, None),
])
def test_parse_reads_the_whole_grammar(text, action, tag, index, note):
    command = parse_ui_feedback(text)
    assert (command.action, command.tag, command.target_index, command.note) == (action, tag, index, note)


def test_a_note_is_cut_at_the_cap_and_says_so():
    command = parse_ui_feedback("/ui bad layout - " + "x" * (NOTE_MAX_CHARS + 40))

    assert len(command.note) == NOTE_MAX_CHARS
    assert command.note_truncated is True


def test_the_index_names_which_item_of_the_answer_was_wrong():
    feedback = RicherFeedback()
    body = _body("/ui bad gambar 3 - foto ketiga blur", "s1", {"reply_to": {"message_id": "m-1"}},
                 {"history": []}, db_opener=opener(feedback))

    assert body["text"] == "feedback sent · bad/gambar · #3"
    assert feedback.records[0]["target_index"] == 3
    assert feedback.records[0]["note"] == "foto ketiga blur"


def test_words_without_the_note_separator_write_nothing():
    feedback = RicherFeedback()
    body = _body("/ui bad gambar foto blur", "s1", {}, {"history": []}, db_opener=opener(feedback))

    assert body == {"action": "help", "text": USAGE_TEXT}
    assert feedback.records == []


def test_list_shows_status_owner_ref_index_and_note():
    feedback = RicherFeedback(rows=[
        FeedbackEntry(ts=1767000000.0, session_id="s1", message_id="m1", answer_index=2, verdict="bad",
                      tag="gambar", model="m-a", target_index=3, note="foto ketiga blur", status="queued"),
        FeedbackEntry(ts=1767000060.0, session_id="s1", message_id="m2", answer_index=3, verdict="bad",
                      tag="layout", model="m-a", note="header nutupin tabel", status="in_progress",
                      owner="agen-ui"),
        FeedbackEntry(ts=1767000120.0, session_id="s1", message_id="m3", answer_index=4, verdict="bad",
                      tag="lambat", model="m-a", status="fixed", ref="#261", owner="agen-ui"),
    ])
    body = _body("/ui list", "s1", {}, {"history": []}, db_opener=opener(feedback))

    first, second, third = body["lines"]
    assert first.endswith("bad/gambar · #3 · queued · – · foto ketiga blur")
    assert second.endswith("bad/layout · – · in_progress · agen-ui · header nutupin tabel")
    # The ref that closed the row is what a reader needs, not who closed it.
    assert third.endswith("bad/lambat · – · fixed · #261 · –")


def test_stats_counts_rows_per_status():
    feedback = FakeFeedback()
    body = _body("/ui stats", "s1", {}, {"history": []}, db_opener=opener(feedback))

    assert body["action"] == "stats"
    assert any(line.startswith("per status:") for line in body["lines"])


def test_undo_says_when_the_newest_row_is_already_claimed():
    class Claimed(RicherFeedback):
        def undo_last(self, session_id):
            return False

    feedback = Claimed(rows=[FeedbackEntry(ts=1767000000.0, session_id="s1", message_id="m1", answer_index=1,
                                           verdict="bad", tag="layout", model="m-a", status="in_progress",
                                           owner="agen-ui")])
    body = _body("/ui undo", "s1", {}, {"history": []}, db_opener=opener(feedback))

    assert body == {"action": "undo", "removed": False, "text": "baris terakhir sudah in progress"}


def test_undo_names_the_rows_own_status_not_in_progress():
    """A closed row is not "in progress": the line says what the row actually is."""

    class Closed(RicherFeedback):
        def undo_last(self, session_id):
            return False

    for status in ("fixed", "wontfix"):
        feedback = Closed(rows=[FeedbackEntry(ts=1767000000.0, session_id="s1", message_id="m1", answer_index=1,
                                              verdict="bad", tag="layout", model="m-a", status=status,
                                              ref="#114", owner="agen-ui")])
        body = _body("/ui undo", "s1", {}, {"history": []}, db_opener=opener(feedback))

        assert body == {"action": "undo", "removed": False, "text": f"baris terakhir sudah {status}"}


def test_list_says_when_a_closed_row_closed():
    """The closed row carries the moment it closed; an open row does not grow that column."""
    feedback = RicherFeedback(rows=[
        FeedbackEntry(ts=1767000120.0, session_id="s1", message_id="m3", answer_index=4, verdict="bad",
                      tag="lambat", model="m-a", status="fixed", ref="#261", owner="agen-ui",
                      updated_ts=1767003720.0),
        FeedbackEntry(ts=1767000180.0, session_id="s1", message_id="m4", answer_index=5, verdict="bad",
                      tag="gambar", model="m-a", status="queued"),
    ])
    body = _body("/ui list", "s1", {}, {"history": []}, db_opener=opener(feedback))

    closed, open_row = body["lines"]
    from tui_gateway.ui_feedback import _stamp

    assert closed.endswith(f"bad/lambat · – · fixed · #261 · – · ditutup {_stamp(1767003720.0)}")
    assert "ditutup" not in open_row


def test_undo_still_says_when_there_is_nothing_to_take_back():
    class Empty(RicherFeedback):
        def undo_last(self, session_id):
            return False

    feedback = Empty()
    body = _body("/ui undo", "s1", {}, {"history": []}, db_opener=opener(feedback))

    assert body == {"action": "undo", "removed": False, "text": "belum ada feedback"}

def test_ui_refuses_attachments_and_leaves_them_staged():
    # The gate answers before TurnClaim exists, so a staged file would be swallowed here.
    session = {"history": [], "attached_images": ["/tmp/one.png"], "attached_media": ["/tmp/two.mp4"]}

    def explode(_session):
        raise AssertionError("a refusal must not open state.db")

    body = ui_feedback_body("/ui ok", "s1", {}, session, db_opener=explode)

    assert body["action"] == "help"
    assert body["attachments_kept"] == 2
    assert "tidak menerima lampiran" in body["text"]
    # The typed notice is what a visual surface draws; the text is the plain fallback.
    assert body["notice"] == {
        "kind": "attachment_rejected",
        "command": "/ui",
        "attachment_count": 2,
        "actions": [
            {"id": "send_as_message", "label": "Kirim sebagai pesan biasa"},
            {"id": "discard_attachments", "label": "Buang lampiran"},
        ],
    }
    assert session["attached_images"] == ["/tmp/one.png"]
    assert session["attached_media"] == ["/tmp/two.mp4"]


def test_ui_refusal_leaves_a_running_turns_attachments_alone():
    # A claim that already took its own keeps them: the /ui reply must not run that turn blind.
    session = {"history": [], "history_lock": threading.Lock(), "attached_images": ["/tmp/a.png"]}
    claim = TurnClaim(session, take_attachments=True)
    session["_turn_claim"] = claim
    session["attached_images"] = ["/tmp/b.png"]  # staged after the claim took its own

    body = ui_feedback_body("/ui ok", "s1", {}, session)

    assert body["attachments_kept"] == 1
    assert session["attached_images"] == ["/tmp/b.png"]
    assert claim.take_attachments() == ["/tmp/a.png"]


def test_ui_with_nothing_staged_still_answers():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui list", "s1", {}, {"history": [], "attached_images": []},
                            db_opener=opener(feedback))
    assert body["action"] == "list"
    assert feedback.calls == [("recent", "s1")]


# ─── what a command does with input the grammar does not expect ──────────────────────────────────

def test_a_superscript_index_answers_usage_instead_of_raising():
    """``"³".isdigit()`` is true while ``int("³")`` raises: the index must be a decimal number."""
    feedback = RicherFeedback()
    body = _body("/ui bad gambar ³", "s1", {}, {"history": []}, db_opener=opener(feedback))

    assert body == {"action": "help", "text": USAGE_TEXT}
    assert feedback.records == []


def test_a_note_that_arrived_on_several_lines_stays_one_row():
    """``/ui list`` is one line per row; a note's own newlines must not draw a second row."""
    feedback = RicherFeedback(rows=[
        FeedbackEntry(ts=1767000000.0, session_id="s1", message_id="m1", answer_index=1, verdict="bad",
                      tag="layout", model="m-a", note="baris satu\nbaris dua"),
    ])
    body = _body("/ui list", "s1", {}, {"history": []}, db_opener=opener(feedback))

    (line,) = body["lines"]
    assert "\n" not in line
    assert line.endswith("baris satu baris dua")


def test_a_note_too_long_for_a_row_is_cut_with_an_ellipsis():
    feedback = RicherFeedback(rows=[
        FeedbackEntry(ts=1767000000.0, session_id="s1", message_id="m1", answer_index=1, verdict="bad",
                      tag="layout", model="m-a", note="x" * NOTE_MAX_CHARS),
    ])
    body = _body("/ui list", "s1", {}, {"history": []}, db_opener=opener(feedback))

    (line,) = body["lines"]
    shown = line.rsplit(" · ", 1)[-1]
    assert shown.endswith("…")
    assert len(shown) <= 80


def test_a_store_that_will_not_open_answers_instead_of_raising():
    """The submit call is not lost to a store that cannot be opened: the reader is told, in one line."""

    @contextlib.contextmanager
    def broken(_session):
        raise RuntimeError("state.db tidak bisa dibuka")
        yield  # pragma: no cover

    body = _body("/ui list", "s1", {}, {"history": []}, db_opener=broken)

    assert body == {"action": "list", "text": "state.db tidak tersedia"}


def test_every_verdict_owes_a_reason():
    """A tag names the kind of fault; the reason is the reader's own words, and every verdict needs one."""
    for text in ("/ui ok", "/ui bad gambar", "/ui bad gambar 3"):
        feedback = RicherFeedback()
        body = _body(text, "s1", {"reply_to": {"message_id": "m-1"}}, {"history": []},
                     db_opener=opener(feedback))

        assert body == {"action": "help", "text": USAGE_TEXT}, text
        assert feedback.records == [], text


def test_a_reason_typed_after_ok_is_stored_instead_of_dropped():
    feedback = RicherFeedback()
    body = _body("/ui ok - tabelnya kebaca", "s1", {"reply_to": {"message_id": "m-1"}}, {"history": []},
                 db_opener=opener(feedback))

    assert body["action"] == "ok"
    assert feedback.records[0]["note"] == "tabelnya kebaca"


def test_feedback_rows_rebuild_each_verdict_as_a_transcript_line():
    """A reloaded `/ui` row is the line the command drew: the typed command plus the answer `prompt.submit`
    gave, oldest first so the thread reads in the order it happened."""
    from tui_gateway.ui_feedback import feedback_rows

    feedback = FakeFeedback()
    feedback.stored = [
        FeedbackEntry(ts=20.0, session_id="s", message_id=None, answer_index=None, verdict="bad", tag="gambar",
                      model=None, target_index=3, note="foto ketiga blur"),
        FeedbackEntry(ts=10.0, session_id="s", message_id=None, answer_index=None, verdict="ok", tag=None,
                      model=None, note="bagus"),
    ]

    rows = feedback_rows(feedback, "s")

    assert [row["ts"] for row in rows] == [10.0, 20.0]
    assert rows[0] == {"ts": 10.0, "command": "/ui ok - bagus",
                       "answer": {"action": "ok", "text": "feedback sent · ok"}}
    assert rows[1]["command"] == "/ui bad gambar 3 - foto ketiga blur"
    assert rows[1]["answer"] == {"action": "bad", "tag": "gambar", "text": "feedback sent · bad/gambar · #3"}


def test_feedback_rows_keep_a_verdict_that_carried_no_note():
    """The note is the reader's words, not part of the command: a verdict without one is still a row."""
    from tui_gateway.ui_feedback import feedback_rows

    feedback = FakeFeedback()
    feedback.stored = [FeedbackEntry(ts=5.0, session_id="s", message_id=None, answer_index=None, verdict="ok",
                                     tag=None, model=None)]

    assert feedback_rows(feedback, "s") == [
        {"ts": 5.0, "command": "/ui ok", "answer": {"action": "ok", "text": "feedback sent · ok"}}]


def test_feedback_rows_are_a_read_and_nothing_else():
    """Rebuilding the transcript asks the store for rows; it never writes one and never touches a message."""
    from tui_gateway.ui_feedback import feedback_rows

    feedback = FakeFeedback()

    assert feedback_rows(feedback, "s") == []
    assert feedback.calls == [("recent", "s")]
    assert feedback.records == []
