"""The reference's ``ui_feedback`` rows: a list inside the profile's store namespace.

Same verbs and same ordering as the SQLite repository; the rows live in the scope store the reference keeps for one
profile, so the contract cases run on both backends without either one knowing about the other.
"""

from __future__ import annotations

import time
from typing import Any, Optional

from persistence.gateway.feedback import FEEDBACK_TAGS, FEEDBACK_VERDICTS, FeedbackEntry, ModelFeedback

from ..backend import register_repository

__all__ = ["InMemoryFeedbackRepository"]


class InMemoryFeedbackRepository:
    """``/ui feedback`` rows of one bound store."""

    def __init__(self, store: Any) -> None:
        self._store = store

    def _rows(self) -> list[dict[str, Any]]:
        return self._store.scope_store(self._store.scope).setdefault("ui_feedback", [])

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
        self._rows().append({
            "ts": time.time() if now is None else float(now),
            "session_id": session_id,
            "message_id": message_id,
            "answer_index": answer_index,
            "verdict": verdict,
            "tag": tag,
            "model": model,
        })

    def undo_last(self, session_id: str) -> bool:
        rows = self._rows()
        for index in range(len(rows) - 1, -1, -1):
            if rows[index]["session_id"] == session_id:
                del rows[index]
                return True
        return False

    def tally(self, session_id: str, *, since: float) -> tuple[ModelFeedback, ...]:
        counts: dict[str, dict[str, int]] = {}
        for row in self._rows():
            if row["session_id"] != session_id or row["ts"] < since:
                continue
            per_model = counts.setdefault(row["model"] or "unknown", {"ok": 0, "bad": 0})
            per_model[row["verdict"]] = per_model.get(row["verdict"], 0) + 1
        return tuple(
            ModelFeedback(model=model, ok=per_model.get("ok", 0), bad=per_model.get("bad", 0))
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
            )
            for _, row in mine[:limit]
        )


register_repository("feedback", InMemoryFeedbackRepository)
