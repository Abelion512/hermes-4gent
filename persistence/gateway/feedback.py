"""``/ui feedback``: one reader's verdict on one answer of the Visual transcript.

``/ui ok`` and ``/ui bad <tag>`` are consumed inside ``prompt.submit`` before the model turn, answer over the same RPC and write one row to the profile's ``state.db``; ``/ui undo`` removes the last row of the session, ``/ui stats`` and ``/ui list`` read them back. Nothing reaches the transcript: no user row, no assistant row, no turn.

The verbs are typed here so the gateway never writes the table itself (``persistence/AGENTS.md``: callers reach a store only through ``persistence_assembly``, and a missing verb is added to the protocol that owns the table, not spelled as SQL at the call site). ``verdict`` is ``ok`` or ``bad``; a ``bad`` verdict may carry one tag from :data:`FEEDBACK_TAGS` naming what was wrong. ``now=None`` reads the wall clock, so a test can pin the row it just wrote.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Protocol, runtime_checkable

__all__ = [
    "FEEDBACK_TAGS",
    "FEEDBACK_VERDICTS",
    "FeedbackEntry",
    "FeedbackRepository",
    "ModelFeedback",
]

FEEDBACK_VERDICTS: tuple[str, ...] = ("ok", "bad")
FEEDBACK_TAGS: tuple[str, ...] = ("gambar", "layout", "kosong", "lambat", "link")


@dataclass(frozen=True, slots=True)
class FeedbackEntry:
    """One stored verdict, as ``/ui list`` prints it."""

    ts: float
    session_id: str
    message_id: Optional[str]
    answer_index: Optional[int]
    verdict: str
    tag: Optional[str]
    model: Optional[str]


@dataclass(frozen=True, slots=True)
class ModelFeedback:
    """How one model did inside the window ``/ui stats`` asks about."""

    model: str
    ok: int
    bad: int


@runtime_checkable
class FeedbackRepository(Protocol):
    """The ``ui_feedback`` rows of the bound profile's store.

    Every verb acts on the store the handle is bound to and takes the session explicitly; none of them takes a scope.
    """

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
        """Store one verdict. ``ValueError`` for a verdict outside :data:`FEEDBACK_VERDICTS` or a tag outside :data:`FEEDBACK_TAGS`."""
        ...

    def undo_last(self, session_id: str) -> bool:
        """Remove the last row written for *session_id*, whatever its timestamp says; ``False`` when the session has none."""
        ...

    def tally(self, session_id: str, *, since: float) -> tuple[ModelFeedback, ...]:
        """Per-model counts of *session_id* at or after *since*, ordered by model name. A row with no model counts as ``unknown``."""
        ...

    def top_tags(self, session_id: str, *, since: float, limit: int) -> tuple[tuple[str, int], ...]:
        """The most-used tags of the ``bad`` verdicts of *session_id* at or after *since*, most used first, ties by tag name."""
        ...

    def recent(self, session_id: str, *, limit: int) -> tuple[FeedbackEntry, ...]:
        """The newest *limit* rows of *session_id*, newest first."""
        ...
