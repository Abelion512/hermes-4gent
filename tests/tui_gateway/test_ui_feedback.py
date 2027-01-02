"""`/ui` feedback parsing, target resolution and replies (ADR-0003).

The store's ``feedback`` repository is faked here: these tests pin the command's contract, not
SQLite. The table and its verbs come from the protocol (``persistence/gateway/feedback.py``).
"""
import contextlib
import threading

import pytest

from persistence.gateway.feedback import ModelFeedback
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

    def record(self, session_id, *, verdict, tag=None, message_id=None, answer_index=None, model=None, now=None):
        self.records.append({
            "session_id": session_id,
            "verdict": verdict,
            "tag": tag,
            "message_id": message_id,
            "answer_index": answer_index,
            "model": model,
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
        return ()


def opener(feedback):
    @contextlib.contextmanager
    def _open(_session):
        yield type("Store", (), {"feedback": feedback})()
    return _open

@pytest.mark.parametrize("text,expected", [
    ("/ui ok", ("ok", None)),
    ("/ui ok please", ("ok", None)),
    ("/ui bad gambar", ("bad", "gambar")),
    ("/ui bad LAYOUT", ("bad", "layout")),
    ("/ui undo", ("undo", None)),
    ("/ui stats", ("stats", None)),
    ("/ui list", ("list", None)),
    ("/ui", ("help", None)),
    ("/ui nope", ("help", None)),
    ("  /ui ok  ", ("ok", None)),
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
    body = ui_feedback_body("/ui ok", "s1", {"reply_to": {"message_id": "m-1"}},
                            {"history": []}, db_opener=opener(feedback))
    assert body["action"] == "ok"
    assert body["text"] == "feedback sent · ok"
    assert feedback.records == [{
        "session_id": "s1",
        "verdict": "ok",
        "tag": None,
        "message_id": "m-1",
        "answer_index": None,
        "model": None,
    }]


def test_bad_with_tag_records_the_tag():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui bad lambat", "s1", {"reply_to": {"message_id": "m-1"}},
                            {"history": []}, db_opener=opener(feedback))
    assert body["text"] == "feedback sent · bad/lambat"
    assert feedback.records[0]["tag"] == "lambat"
    assert feedback.records[0]["verdict"] == "bad"


def test_unknown_tag_answers_usage_and_writes_nothing():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui bad warna", "s1", {}, {"history": []}, db_opener=opener(feedback))
    assert body == {"action": "help", "text": USAGE_TEXT}
    assert feedback.records == []


def test_no_answer_anywhere_writes_nothing():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui ok", "s1", {}, {"history": [{"role": "user"}]},
                            db_opener=opener(feedback))
    assert body == {"action": "ok", "text": NO_ANSWER_TEXT}
    assert feedback.records == []


def test_falls_back_to_the_last_answer_without_a_reply():
    feedback = FakeFeedback()
    body = ui_feedback_body("/ui ok", "s1", {},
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
