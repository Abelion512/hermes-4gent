"""`/ui` feedback parsing, target resolution and replies (ADR-0003).

The store is faked here: these tests pin the command's contract, not SQLite. The tables
themselves come from the schema (``persistence/sqlite/_schema_ddl.py``).
"""
import contextlib

import pytest

from tui_gateway.ui_feedback import (
    NO_ANSWER_TEXT,
    USAGE_TEXT,
    last_answer,
    parse_ui_command,
    reply_target,
    ui_feedback_body,
)


class FakeHolder:
    def __init__(self):
        self.writes = []
        self.deletes = 0
        self.reads = []

    def _write_sql(self, sql, params=()):
        self.writes.append((sql, params))

    def _write_rowcount(self, sql, params=()):
        self.deletes += 1
        return 1

    def _read_all(self, sql, params=()):
        self.reads.append((sql, params))
        return []


def opener(holder):
    @contextlib.contextmanager
    def _open(_session):
        yield type("Store", (), {"holder": lambda self=None: holder})()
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
    holder = FakeHolder()
    body = ui_feedback_body("/ui ok", "s1", {"reply_to": {"message_id": "m-1"}},
                            {"history": []}, db_opener=opener(holder))
    assert body["action"] == "ok"
    assert body["text"] == "feedback sent · ok"
    assert len(holder.writes) == 1
    sql, params = holder.writes[0]
    assert "INSERT INTO ui_feedback" in sql
    assert params[1] == "s1" and params[2] == "m-1" and params[4] == "ok" and params[5] is None


def test_bad_with_tag_records_the_tag():
    holder = FakeHolder()
    body = ui_feedback_body("/ui bad lambat", "s1", {"reply_to": {"message_id": "m-1"}},
                            {"history": []}, db_opener=opener(holder))
    assert body["text"] == "feedback sent · bad/lambat"
    assert holder.writes[0][1][5] == "lambat"


def test_unknown_tag_answers_usage_and_writes_nothing():
    holder = FakeHolder()
    body = ui_feedback_body("/ui bad warna", "s1", {}, {"history": []}, db_opener=opener(holder))
    assert body == {"action": "help", "text": USAGE_TEXT}
    assert holder.writes == []


def test_no_answer_anywhere_writes_nothing():
    holder = FakeHolder()
    body = ui_feedback_body("/ui ok", "s1", {}, {"history": [{"role": "user"}]},
                            db_opener=opener(holder))
    assert body == {"action": "ok", "text": NO_ANSWER_TEXT}
    assert holder.writes == []


def test_falls_back_to_the_last_answer_without_a_reply():
    holder = FakeHolder()
    body = ui_feedback_body("/ui ok", "s1", {},
                            {"history": [{"role": "assistant", "row_id": 3, "model": "m1"}]},
                            db_opener=opener(holder))
    assert body["action"] == "ok"
    _sql, params = holder.writes[0]
    assert params[2] == "3" and params[3] == 1 and params[6] == "m1"


def test_undo_reports_whether_anything_was_removed():
    holder = FakeHolder()
    body = ui_feedback_body("/ui undo", "s1", {}, {"history": []}, db_opener=opener(holder))
    assert body == {"action": "undo", "removed": True, "text": "feedback terakhir dihapus"}
    assert holder.deletes == 1


def test_stats_and_list_answer_a_line():
    holder = FakeHolder()
    for command in ("/ui stats", "/ui list"):
        body = ui_feedback_body(command, "s1", {}, {"history": []}, db_opener=opener(holder))
        assert body["action"] in ("stats", "list")
        assert isinstance(body["text"], str) and body["text"]
    # stats reads the per-model tally and the top tags; list reads one page.
    assert len(holder.reads) == 3


def test_a_normal_message_is_not_a_command():
    holder = FakeHolder()
    assert ui_feedback_body("halo", "s1", {}, {"history": []}, db_opener=opener(holder)) is None
    assert holder.writes == [] and holder.reads == []
