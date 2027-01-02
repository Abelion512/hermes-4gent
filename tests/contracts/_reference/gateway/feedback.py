"""The reference's ``ui_feedback`` rows: a list inside the profile's store namespace.

Same verbs and same ordering as the SQLite repository; the rows live in the scope store the reference keeps for one
profile, so the contract cases run on both backends without either one knowing about the other.
"""

from __future__ import annotations

import time
from typing import Any, Optional

from persistence.gateway.feedback import (
    FEEDBACK_INITIAL_STATUS,
    FEEDBACK_STATUSES,
    FEEDBACK_TAGS,
    FEEDBACK_VERDICTS,
    FeedbackEntry,
    ModelFeedback,
)

from ..backend import register_repository

__all__ = ["InMemoryFeedbackRepository"]

# Statuses a row may be moved OUT of, per destination (the SQLite repository's guard, in Python).
_MOVE_FROM: dict[str, tuple[str, ...]] = {
    "in_progress": (FEEDBACK_INITIAL_STATUS,),
    FEEDBACK_INITIAL_STATUS: ("in_progress",),
    "fixed": ("queued", "in_progress"),
    "wontfix": ("queued", "in_progress"),
}


class InMemoryFeedbackRepository:
    """``/ui feedback`` rows of one bound store."""

    def __init__(self, store: Any) -> None:
        self._store = store

    def _rows(self) -> list[dict[str, Any]]:
        return self._store.scope_store(self._store.scope).setdefault("ui_feedback", [])

    def _next_id(self) -> int:
        return max((int(row["id"]) for row in self._rows()), default=0) + 1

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
        self._rows().append({
            "id": self._next_id(),
            "ts": time.time() if now is None else float(now),
            "session_id": session_id,
            "message_id": message_id,
            "answer_index": answer_index,
            "verdict": verdict,
            "tag": tag,
            "model": model,
            "target_index": target_index,
            "note": note,
            "status": FEEDBACK_INITIAL_STATUS,
            "ref": None,
            "owner": None,
            "updated_ts": None,
        })

    def undo_last(self, session_id: str) -> bool:
        rows = self._rows()
        newest = self._newest(session_id)
        if newest is None or newest["status"] != FEEDBACK_INITIAL_STATUS:
            return False
        rows.remove(newest)
        return True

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
            raise ValueError("releasing a claim needs the owner that claimed it")
        row = self._row(session_id, row_id)
        if row is None or row["status"] not in _MOVE_FROM[status]:
            return False
        if status == FEEDBACK_INITIAL_STATUS and row["owner"] != owner:
            # Releasing a claim is the claimant's own move, never a third party's.
            return False
        row["status"] = status
        # A release hands the row back unowned; every other move records whoever holds it now, and a
        # close that names nobody keeps the owner the row already had.
        row["owner"] = None if status == FEEDBACK_INITIAL_STATUS else (owner or row["owner"])
        row["ref"] = ref
        row["updated_ts"] = time.time() if now is None else float(now)
        return True

    def tally(self, session_id: str, *, since: float) -> tuple[ModelFeedback, ...]:
        counts: dict[str, dict[str, int]] = {}
        for row in self._rows():
            if row["session_id"] != session_id or row["ts"] < since:
                continue
            per_model = counts.setdefault(
                row["model"] or "unknown",
                {"ok": 0, "bad": 0, "queued": 0, "in_progress": 0, "fixed": 0, "wontfix": 0},
            )
            per_model[row["verdict"]] = per_model.get(row["verdict"], 0) + 1
            per_model[row["status"]] = per_model.get(row["status"], 0) + 1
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
        counts: dict[str, int] = {}
        for row in self._rows():
            if row["session_id"] != session_id or row["ts"] < since:
                continue
            if row["verdict"] != "bad" or row["tag"] is None:
                continue
            counts[row["tag"]] = counts.get(row["tag"], 0) + 1
        ordered = sorted(counts.items(), key=lambda item: (-item[1], item[0]))
        return tuple(ordered[:limit])

    def recent(self, session_id: str, *, limit: int) -> tuple[FeedbackEntry, ...]:
        mine = [(index, row) for index, row in enumerate(self._rows()) if row["session_id"] == session_id]
        mine.sort(key=lambda pair: (pair[1]["ts"], pair[0]), reverse=True)
        return tuple(
            FeedbackEntry(
                ts=float(row["ts"]),
                session_id=row["session_id"],
                message_id=row["message_id"],
                answer_index=row["answer_index"],
                verdict=row["verdict"],
                tag=row["tag"],
                model=row["model"],
                target_index=row["target_index"],
                note=row["note"],
                status=row["status"],
                ref=row["ref"],
                owner=row["owner"],
                updated_ts=row["updated_ts"],
            )
            for _, row in mine[:limit]
        )

    def _newest(self, session_id: str) -> Optional[dict[str, Any]]:
        """The row written last for *session_id* (the reference's write order is its list order)."""
        for row in reversed(self._rows()):
            if row["session_id"] == session_id:
                return row
        return None

    def _row(self, session_id: str, row_id: Optional[int]) -> Optional[dict[str, Any]]:
        if row_id is None:
            return self._newest(session_id)
        for row in reversed(self._rows()):
            if row["session_id"] == session_id and int(row["id"]) == int(row_id):
                return row
        return None


def _clean(value: Optional[str]) -> Optional[str]:
    """An optional label with its outer whitespace gone; ``None`` for blank, so " " is not an owner."""
    if value is None:
        return None
    text = str(value).strip()
    return text or None


register_repository("feedback", InMemoryFeedbackRepository)
