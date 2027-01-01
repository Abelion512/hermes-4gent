"""The ``ui_feedback`` rows of the bound profile's ``state.db``.

The table is declared in the core schema (``persistence/sqlite/_schema_ddl.py``); this module owns its verbs. Every
write is one transaction through the holder, so a verdict is on disk before ``/ui ok`` answers.
"""

from __future__ import annotations

import time
from typing import TYPE_CHECKING, Any, Optional

from persistence.gateway.feedback import FEEDBACK_TAGS, FEEDBACK_VERDICTS, FeedbackEntry, ModelFeedback

from .._backend import register_repository

if TYPE_CHECKING:
    from .._backend import SQLiteStore

__all__ = ["SQLiteFeedbackRepository"]

_INSERT = (
    "INSERT INTO ui_feedback (ts, session_id, message_id, answer_index, verdict, tag, model, note)"
    " VALUES (?, ?, ?, ?, ?, ?, ?, NULL)"
)
# The row's own id, not its timestamp: ``/ui undo`` takes back the verdict the reader just
# gave, and a clock that steps backwards between two verdicts must not make it take the other one.
_UNDO = (
    "DELETE FROM ui_feedback WHERE id = ("
    " SELECT id FROM ui_feedback WHERE session_id = ? ORDER BY id DESC LIMIT 1)"
)
_TALLY = (
    "SELECT model, verdict, COUNT(*) FROM ui_feedback"
    " WHERE session_id = ? AND ts >= ? GROUP BY model, verdict"
)
_TAGS = (
    "SELECT tag, COUNT(*) FROM ui_feedback"
    " WHERE session_id = ? AND ts >= ? AND verdict = 'bad' AND tag IS NOT NULL"
    " GROUP BY tag ORDER BY 2 DESC, tag ASC LIMIT ?"
)
_RECENT = (
    "SELECT ts, session_id, message_id, answer_index, verdict, tag, model FROM ui_feedback"
    " WHERE session_id = ? ORDER BY ts DESC, id DESC LIMIT ?"
)


class SQLiteFeedbackRepository:
    """``/ui feedback`` rows: one insert, one undo, two reads."""

    def __init__(self, store: "SQLiteStore") -> None:
        self._store = store

    def _holder(self) -> Any:
        return self._store.holder()

    def record(
        self,
        session_id: str,
        *,
        verdict: str,
        tag: Optional[str] = None,
        message_id: Optional[str] = None,
        answer_index: Optional[int] = None,
        model: Optional[str] = None,
        now: Optional[float] = None,
    ) -> None:
        if verdict not in FEEDBACK_VERDICTS:
            raise ValueError(f"unknown verdict {verdict!r}; expected one of {FEEDBACK_VERDICTS}")
        if tag is not None and tag not in FEEDBACK_TAGS:
            raise ValueError(f"unknown tag {tag!r}; expected one of {FEEDBACK_TAGS}")
        self._holder()._write_sql(
            _INSERT,
            (time.time() if now is None else float(now), session_id, message_id, answer_index, verdict, tag, model),
        )

    def undo_last(self, session_id: str) -> bool:
        return self._holder()._write_rowcount(_UNDO, (session_id,)) > 0

    def tally(self, session_id: str, *, since: float) -> tuple[ModelFeedback, ...]:
        counts: dict[str, dict[str, int]] = {}
        for model, verdict, count in self._holder()._read_all(_TALLY, (session_id, float(since))):
            per_model = counts.setdefault(model or "unknown", {"ok": 0, "bad": 0})
            per_model[str(verdict)] = int(count)
        return tuple(
            ModelFeedback(model=model, ok=per_model.get("ok", 0), bad=per_model.get("bad", 0))
            for model, per_model in sorted(counts.items())
        )

    def top_tags(self, session_id: str, *, since: float, limit: int) -> tuple[tuple[str, int], ...]:
        rows = self._holder()._read_all(_TAGS, (session_id, float(since), int(limit)))
        return tuple((str(tag), int(count)) for tag, count in rows)

    def recent(self, session_id: str, *, limit: int) -> tuple[FeedbackEntry, ...]:
        rows = self._holder()._read_all(_RECENT, (session_id, int(limit)))
        return tuple(
            FeedbackEntry(
                ts=float(ts),
                session_id=str(row_session),
                message_id=None if message_id is None else str(message_id),
                answer_index=None if answer_index is None else int(answer_index),
                verdict=str(verdict),
                tag=None if tag is None else str(tag),
                model=None if model is None else str(model),
            )
            for ts, row_session, message_id, answer_index, verdict, tag, model in rows
        )


register_repository("feedback", SQLiteFeedbackRepository)
