"""The ``ui_feedback`` rows of the bound profile's ``state.db``.

The table is declared in the core schema (``persistence/sqlite/_schema_ddl.py``); this module owns its verbs. Every
write is one transaction through the holder, so a verdict is on disk before ``/ui ok`` answers.
"""

from __future__ import annotations

import time
from typing import TYPE_CHECKING, Any, Optional

from persistence.gateway.feedback import (
    FEEDBACK_INITIAL_STATUS,
    FEEDBACK_STATUSES,
    FEEDBACK_TAGS,
    FEEDBACK_VERDICTS,
    FeedbackEntry,
    ModelFeedback,
)

from .._backend import register_repository

if TYPE_CHECKING:
    from .._backend import SQLiteStore

__all__ = ["SQLiteFeedbackRepository"]

# ``status`` is left to the column's own DEFAULT 'queued', so a row written by an older build of this
# module (no status in its INSERT) still reads as queued once the column exists.
_INSERT = (
    "INSERT INTO ui_feedback (ts, session_id, message_id, answer_index, verdict, tag, model, note, target_index)"
    " VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)"
)
# The row's own id, not its timestamp: ``/ui undo`` takes back the verdict the reader just
# gave, and a clock that steps backwards between two verdicts must not make it take the other one.
# Only a row nobody has claimed is the reader's to take back; a claimed row belongs to the lane.
_UNDO = (
    "DELETE FROM ui_feedback WHERE id = ("
    " SELECT id FROM ui_feedback WHERE session_id = ? ORDER BY id DESC LIMIT 1)"
    " AND status = 'queued'"
)
_TALLY = (
    "SELECT model, verdict, status, COUNT(*) FROM ui_feedback"
    " WHERE session_id = ? AND ts >= ? GROUP BY model, verdict, status"
)
_TAGS = (
    "SELECT tag, COUNT(*) FROM ui_feedback"
    " WHERE session_id = ? AND ts >= ? AND verdict = 'bad' AND tag IS NOT NULL"
    " GROUP BY tag ORDER BY 2 DESC, tag ASC LIMIT ?"
)
_RECENT = (
    "SELECT ts, session_id, message_id, answer_index, verdict, tag, model, target_index, note, status, ref,"
    " owner, updated_ts"
    " FROM ui_feedback WHERE session_id = ? ORDER BY ts DESC, id DESC LIMIT ?"
)
# One statement per legal move, so the row cannot be claimed and closed by a racing second caller:
# the guard is in the WHERE clause and ``rowcount`` says whether this caller won.
_STATUS_UPDATE = (
    "UPDATE ui_feedback SET status = ?, owner = {owner_set}, ref = ?, updated_ts = ?"
    " WHERE id = (SELECT id FROM ui_feedback WHERE session_id = ?{which} ORDER BY id DESC LIMIT 1)"
    " AND status IN ({allowed}){owned}"
)
# Statuses a row may be moved OUT of, per destination.
_MOVE_FROM: dict[str, tuple[str, ...]] = {
    "in_progress": (FEEDBACK_INITIAL_STATUS,),
    FEEDBACK_INITIAL_STATUS: ("in_progress",),
    "fixed": ("queued", "in_progress"),
    "wontfix": ("queued", "in_progress"),
}


class SQLiteFeedbackRepository:
    """``/ui feedback`` rows: one insert, one undo, one status move, three reads."""

    def __init__(self, store: SQLiteStore) -> None:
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
        target_index: Optional[int] = None,
        model: Optional[str] = None,
        note: Optional[str] = None,
        now: Optional[float] = None,
    ) -> None:
        if verdict not in FEEDBACK_VERDICTS:
            raise ValueError(f"unknown verdict {verdict!r}; expected one of {FEEDBACK_VERDICTS}")
        if tag is not None and tag not in FEEDBACK_TAGS:
            raise ValueError(f"unknown tag {tag!r}; expected one of {FEEDBACK_TAGS}")
        if target_index is not None and target_index < 1:
            raise ValueError(f"target_index {target_index!r} is 1-based; expected 1 or more")
        self._holder()._write_sql(
            _INSERT,
            (
                time.time() if now is None else float(now),
                session_id,
                message_id,
                answer_index,
                verdict,
                tag,
                model,
                note,
                target_index,
            ),
        )

    def undo_last(self, session_id: str) -> bool:
        return self._holder()._write_rowcount(_UNDO, (session_id,)) > 0

    def update_status(
        self,
        session_id: str,
        *,
        status: str,
        owner: Optional[str] = None,
        ref: Optional[str] = None,
        row_id: Optional[int] = None,
        now: Optional[float] = None,
    ) -> bool:
        owner = _clean(owner)
        ref = _clean(ref)
        if status not in FEEDBACK_STATUSES:
            raise ValueError(f"unknown status {status!r}; expected one of {FEEDBACK_STATUSES}")
        if status == "in_progress" and not owner:
            raise ValueError("an in_progress row needs an owner")
        if status == "fixed" and not ref:
            raise ValueError("a fixed row needs a ref (PR number, PR URL or commit sha)")
        if status == "wontfix" and not ref:
            raise ValueError("a wontfix row needs the reason in ref")
        if status == FEEDBACK_INITIAL_STATUS and not owner:
            # A release is matched against the claim it undoes; without an owner there is nothing to
            # match, and the statement would answer "no such row" instead of saying what is missing.
            raise ValueError("releasing a claim needs the owner that claimed it")
        allowed = _MOVE_FROM[status]
        owned = ""
        # A release hands the row back unowned; every other move records whoever holds it now, and a
        # close that names nobody keeps the owner the row already had instead of erasing the claim.
        release = status == FEEDBACK_INITIAL_STATUS
        stored_owner = None if release else owner
        params: list[Any] = [status, stored_owner, ref, time.time() if now is None else float(now)]
        if status == FEEDBACK_INITIAL_STATUS:
            # Releasing a claim is the claimant's own move, never a third party's.
            owned = " AND owner = ?"
        params.append(session_id)
        sql = _STATUS_UPDATE.format(
            owner_set="?" if release else "COALESCE(?, owner)",
            which=" AND id = ?" if row_id is not None else "",
            allowed=", ".join("?" for _ in allowed),
            owned=owned,
        )
        if row_id is not None:
            params.append(int(row_id))
        params.extend(allowed)
        if owned:
            params.append(owner)
        return self._holder()._write_rowcount(sql, tuple(params)) > 0

    def tally(self, session_id: str, *, since: float) -> tuple[ModelFeedback, ...]:
        counts: dict[str, dict[str, int]] = {}
        for model, verdict, status, count in self._holder()._read_all(_TALLY, (session_id, float(since))):
            per_model = counts.setdefault(
                model or "unknown",
                {"ok": 0, "bad": 0, "queued": 0, "in_progress": 0, "fixed": 0, "wontfix": 0},
            )
            if verdict in FEEDBACK_VERDICTS:
                per_model[str(verdict)] += int(count)
            if status in FEEDBACK_STATUSES:
                per_model[str(status)] += int(count)
        return tuple(
            ModelFeedback(
                model=model,
                ok=per_model["ok"],
                bad=per_model["bad"],
                queued=per_model["queued"],
                in_progress=per_model["in_progress"],
                fixed=per_model["fixed"],
                wontfix=per_model["wontfix"],
            )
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
                target_index=None if target_index is None else int(target_index),
                note=None if note is None else str(note),
                status=str(status) if status in FEEDBACK_STATUSES else FEEDBACK_INITIAL_STATUS,
                ref=None if ref is None else str(ref),
                owner=None if owner is None else str(owner),
                updated_ts=None if updated_ts is None else float(updated_ts),
            )
            for (ts, row_session, message_id, answer_index, verdict, tag, model, target_index, note, status, ref,
                 owner, updated_ts) in rows
        )


def _clean(value: Optional[str]) -> Optional[str]:
    """An optional label with its outer whitespace gone; ``None`` for blank, so " " is not an owner."""
    if value is None:
        return None
    text = str(value).strip()
    return text or None


register_repository("feedback", SQLiteFeedbackRepository)
