"""``ui_feedback`` from the release before target/status/owner/ref upgrades in place.

The five columns are declarative (``_schema_ddl.py``) and the reconciler adds them on the next
writable open, so a store written by the previous build keeps its rows, reads them as ``queued``
with no ref, and gains the status index in the same open. A second open must not migrate twice.
"""

from __future__ import annotations

import contextlib
import sqlite3
from contextlib import closing
from pathlib import Path

from persistence import ProfileScope
from persistence.sqlite import SQLiteBackend

# The columns the release before this one wrote, in the order its DDL declared them.
_OLD_COLUMNS = ("id", "ts", "session_id", "message_id", "answer_index", "verdict", "tag", "model", "note")
_NEW_COLUMNS = ("target_index", "status", "ref", "owner", "updated_ts")


@contextlib.contextmanager
def _store(db_path: Path):
    """A writable SQLite store on *db_path*, closed on exit."""
    scope = ProfileScope(profile_dir=db_path.parent, name=db_path.parent.name)
    backend = SQLiteBackend({scope.hermes_home_key: db_path})
    try:
        yield backend.open(scope)
    finally:
        backend.close()


def _columns(path: Path) -> list[str]:
    with closing(sqlite3.connect(path)) as conn:
        return [row[1] for row in conn.execute("PRAGMA table_info(ui_feedback)")]


def _indexes(path: Path) -> set[str]:
    with closing(sqlite3.connect(path)) as conn:
        return {row[0] for row in conn.execute("SELECT name FROM sqlite_master WHERE type = 'index'")}


def _downgrade_to_previous_release(path: Path) -> None:
    """The table as the previous build left it, plus one row it wrote."""
    with closing(sqlite3.connect(path)) as conn:
        conn.execute("DROP INDEX IF EXISTS idx_ui_feedback_status")
        for column in _NEW_COLUMNS:
            conn.execute(f"ALTER TABLE ui_feedback DROP COLUMN {column}")
        conn.execute(
            "INSERT INTO ui_feedback (ts, session_id, message_id, answer_index, verdict, tag, model, note)"
            " VALUES (100.0, 's-old', 'm-old', 1, 'bad', 'layout', 'm-a', 'dari build lama')"
        )
        conn.commit()
    assert "status" not in _columns(path)


def test_previous_release_store_upgrades_in_place(tmp_path: Path):
    path = tmp_path / "state.db"
    with _store(path) as store:
        store.feedback.record("s-1", verdict="bad", tag="gambar", model="m-a", target_index=3,
                              note="foto ketiga blur", now=200.0)
    _downgrade_to_previous_release(path)

    with _store(path) as store:
        # A row the old build wrote reads as queued, unclaimed and unfixed. (The first touch is what
        # opens the store, so the schema assertions below read it after the reconciler ran.)
        old = store.feedback.recent("s-old", limit=10)
        assert [(row.verdict, row.status, row.ref, row.owner) for row in old] == [("bad", "queued", None, None)]
        assert old[0].note == "dari build lama"

        # Additive: the reconciler appends every column, nothing is rewritten.
        columns = _columns(path)
        assert columns[: len(_OLD_COLUMNS)] == list(_OLD_COLUMNS)
        assert set(_NEW_COLUMNS) <= set(columns)
        # The index names a column the reconciler just added, so it is created after that.
        assert "idx_ui_feedback_status" in _indexes(path)

        # And the row this build wrote kept the fields the old table could hold; the dropped column
        # is the one the previous release never had, so it reads empty.
        mine = store.feedback.recent("s-1", limit=10)
        assert [(row.target_index, row.note, row.status) for row in mine] == [(None, "foto ketiga blur", "queued")]

    # A second open does not migrate again (a duplicate ADD would have raised, not returned here).
    with _store(path) as store:
        assert store.feedback.recent("s-old", limit=10)[0].status == "queued"
        assert store.feedback.update_status("s-old", status="in_progress", owner="agen-ui")
        assert store.feedback.undo_last("s-old") is False
