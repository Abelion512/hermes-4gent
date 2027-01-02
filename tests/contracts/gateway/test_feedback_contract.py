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


# ─── target index, note, status and owner ────────────────────────────────────────────────────────


def test_a_row_keeps_the_index_and_the_note_it_was_written_with(backend, scope_a):
    store = backend.open(scope_a)

    _record(store, "s-1", "bad", tag="gambar", target_index=3, note="foto ketiga blur - masih kebaca", now=100.0)

    row = store.feedback.recent("s-1", limit=10)[0]
    assert (row.target_index, row.note) == (3, "foto ketiga blur - masih kebaca")
    # A new row is queued, unclaimed and unfixed: the reader's command never moves it further.
    assert (row.status, row.owner, row.ref) == ("queued", None, None)


def test_an_index_below_one_is_refused(backend, scope_a):
    store = backend.open(scope_a)

    with pytest.raises(ValueError):
        store.feedback.record("s-1", verdict="bad", tag="gambar", target_index=0)


def test_claiming_a_row_sets_in_progress_and_its_owner(backend, scope_a):
    store = backend.open(scope_a)
    _record(store, "s-1", "bad", tag="layout", now=100.0)

    assert store.feedback.update_status("s-1", status="in_progress", owner="agen-ui") is True

    row = store.feedback.recent("s-1", limit=10)[0]
    assert (row.status, row.owner, row.ref) == ("in_progress", "agen-ui", None)
    # One owner per row: a second claim finds it already taken.
    assert store.feedback.update_status("s-1", status="in_progress", owner="agen-lain") is False


def test_a_claim_needs_an_owner(backend, scope_a):
    store = backend.open(scope_a)
    _record(store, "s-1", "bad", tag="layout", now=100.0)

    with pytest.raises(ValueError):
        store.feedback.update_status("s-1", status="in_progress")
    with pytest.raises(ValueError):
        store.feedback.update_status("s-1", status="in_progress", owner="   ")


def test_releasing_a_claim_is_the_claimants_own_move(backend, scope_a):
    store = backend.open(scope_a)
    _record(store, "s-1", "bad", tag="lambat", now=100.0)
    assert store.feedback.update_status("s-1", status="in_progress", owner="agen-ui")

    assert store.feedback.update_status("s-1", status="queued", owner="agen-lain") is False
    assert store.feedback.update_status("s-1", status="queued", owner="agen-ui") is True

    row = store.feedback.recent("s-1", limit=10)[0]
    assert (row.status, row.owner) == ("queued", None)


def test_fixed_needs_a_ref_and_a_closed_row_stays_closed(backend, scope_a):
    store = backend.open(scope_a)
    _record(store, "s-1", "bad", tag="gambar", now=100.0)

    with pytest.raises(ValueError):
        store.feedback.update_status("s-1", status="fixed")
    with pytest.raises(ValueError):
        store.feedback.update_status("s-1", status="wontfix")

    assert store.feedback.update_status("s-1", status="fixed", ref="#261", owner="agen-ui") is True

    row = store.feedback.recent("s-1", limit=10)[0]
    assert (row.status, row.ref, row.owner) == ("fixed", "#261", "agen-ui")
    # Terminal: reopening means a new row, so a closed one refuses every move.
    assert store.feedback.update_status("s-1", status="in_progress", owner="agen-ui") is False
    assert store.feedback.update_status("s-1", status="wontfix", ref="bukan bug") is False


def test_a_wontfix_carries_its_reason(backend, scope_a):
    store = backend.open(scope_a)
    _record(store, "s-1", "bad", tag="kosong", now=100.0)

    assert store.feedback.update_status("s-1", status="wontfix", ref="bukan bug, kartu kosong memang disengaja")

    assert store.feedback.recent("s-1", limit=10)[0].status == "wontfix"


def test_undo_leaves_a_claimed_row_alone(backend, scope_a):
    store = backend.open(scope_a)
    _record(store, "s-1", "bad", tag="layout", now=100.0)
    assert store.feedback.update_status("s-1", status="in_progress", owner="agen-ui")

    assert store.feedback.undo_last("s-1") is False
    assert len(store.feedback.recent("s-1", limit=10)) == 1


def test_stats_counts_each_status(backend, scope_a):
    store = backend.open(scope_a)
    _record(store, "s-1", "bad", tag="layout", model="m-a", now=100.0)
    _record(store, "s-1", "bad", tag="gambar", model="m-a", now=200.0)
    _record(store, "s-1", "ok", model="m-a", now=300.0)
    assert store.feedback.update_status("s-1", status="in_progress", owner="agen-ui", now=400.0)

    (row,) = store.feedback.tally("s-1", since=0.0)

    assert (row.ok, row.bad) == (1, 2)
    assert row.statuses() == (("queued", 2), ("in_progress", 1), ("fixed", 0), ("wontfix", 0))


def test_releasing_a_claim_needs_the_owner_that_claimed_it(backend, scope_a):
    store = backend.open(scope_a)
    _record(store, "s-1", "bad", tag="lambat", now=100.0)
    assert store.feedback.update_status("s-1", status="in_progress", owner="agen-ui")

    # Without an owner there is nothing to match the claim against: say so, do not answer "no such row".
    with pytest.raises(ValueError):
        store.feedback.update_status("s-1", status="queued")
    with pytest.raises(ValueError):
        store.feedback.update_status("s-1", status="queued", owner="   ")

    assert store.feedback.recent("s-1", limit=10)[0].owner == "agen-ui"


def test_closing_a_claimed_row_keeps_the_owner_that_held_it(backend, scope_a):
    store = backend.open(scope_a)
    _record(store, "s-1", "bad", tag="gambar", now=100.0)
    assert store.feedback.update_status("s-1", status="in_progress", owner="agen-ui")

    # A close that names nobody is still the same claim being closed; the row does not lose its owner.
    assert store.feedback.update_status("s-1", status="fixed", ref="#114") is True

    row = store.feedback.recent("s-1", limit=10)[0]
    assert (row.status, row.ref, row.owner) == ("fixed", "#114", "agen-ui")
