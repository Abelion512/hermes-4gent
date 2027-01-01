"""Contract cases for ``/ui feedback``: one verdict row per judgement, an undo that removes only the newest row of the session, and the two reads ``/ui stats`` and ``/ui list`` print.

Every case runs on every registered backend and seeds through the public verbs only.
"""

from __future__ import annotations

import pytest


def _record(store, sid: str, verdict: str = "ok", **kw) -> None:
    store.feedback.record(sid, verdict=verdict, **kw)


def test_a_verdict_is_read_back_newest_first(backend, scope_a):
    store = backend.open(scope_a)

    _record(store, "s-1", "ok", model="m-a", now=100.0)
    _record(store, "s-1", "bad", tag="layout", model="m-a", message_id="msg-1", answer_index=2, now=200.0)

    rows = store.feedback.recent("s-1", limit=10)

    assert [row.verdict for row in rows] == ["bad", "ok"]
    assert rows[0].tag == "layout"
    assert rows[0].message_id == "msg-1"
    assert rows[0].answer_index == 2


def test_another_session_is_not_read(backend, scope_a):
    store = backend.open(scope_a)

    _record(store, "s-1", "ok", now=100.0)
    _record(store, "s-2", "bad", tag="gambar", now=200.0)

    assert [row.session_id for row in store.feedback.recent("s-1", limit=10)] == ["s-1"]
    assert store.feedback.recent("s-3", limit=10) == ()


def test_undo_removes_the_newest_row_of_that_session_only(backend, scope_a):
    store = backend.open(scope_a)

    _record(store, "s-1", "ok", now=100.0)
    _record(store, "s-1", "bad", tag="lambat", now=200.0)
    _record(store, "s-2", "ok", now=300.0)

    assert store.feedback.undo_last("s-1") is True
    assert [row.verdict for row in store.feedback.recent("s-1", limit=10)] == ["ok"]
    assert [row.session_id for row in store.feedback.recent("s-2", limit=10)] == ["s-2"]
    assert store.feedback.undo_last("s-1") is True
    assert store.feedback.undo_last("s-1") is False


def test_undo_follows_the_write_order_not_the_clock(backend, scope_a):
    store = backend.open(scope_a)

    # A clock that steps back between two verdicts must not decide which one undo takes.
    _record(store, "s-1", "ok", now=300.0)
    _record(store, "s-1", "bad", tag="gambar", now=100.0)

    assert store.feedback.undo_last("s-1") is True
    assert [row.verdict for row in store.feedback.recent("s-1", limit=10)] == ["ok"]


def test_stats_counts_per_model_inside_the_window(backend, scope_a):
    store = backend.open(scope_a)

    _record(store, "s-1", "ok", model="m-a", now=100.0)
    _record(store, "s-1", "bad", tag="layout", model="m-a", now=200.0)
    _record(store, "s-1", "bad", tag="layout", model=None, now=300.0)

    tally = store.feedback.tally("s-1", since=50.0)

    assert [(row.model, row.ok, row.bad) for row in tally] == [("m-a", 1, 1), ("unknown", 0, 1)]
    assert store.feedback.tally("s-1", since=250.0) == tuple(row for row in tally if row.model == "unknown")


def test_top_tags_are_the_most_used_bad_tags(backend, scope_a):
    store = backend.open(scope_a)

    for index, tag in enumerate(("layout", "layout", "gambar")):
        _record(store, "s-1", "bad", tag=tag, now=100.0 + index)
    _record(store, "s-1", "ok", now=200.0)

    assert store.feedback.top_tags("s-1", since=0.0, limit=3) == (("layout", 2), ("gambar", 1))


def test_a_verdict_outside_the_vocabulary_is_refused(backend, scope_a):
    store = backend.open(scope_a)

    with pytest.raises(ValueError):
        store.feedback.record("s-1", verdict="maybe")
    with pytest.raises(ValueError):
        store.feedback.record("s-1", verdict="bad", tag="warna")
