"""``/ui feedback``: one reader's verdict on one answer of the Visual transcript.

``/ui ok`` and ``/ui bad <tag> [n] [- <note>]`` are consumed inside ``prompt.submit`` before the model turn, answer over the same RPC and write one row to the profile's ``state.db``; ``/ui undo`` removes the last row of the session while nobody has claimed it, ``/ui stats`` and ``/ui list`` read them back. Nothing reaches the transcript: no user row, no assistant row, no turn.

The verbs are typed here so the gateway never writes the table itself (``persistence/AGENTS.md``: callers reach a store only through ``persistence_assembly``, and a missing verb is added to the protocol that owns the table, not spelled as SQL at the call site). ``verdict`` is ``ok`` or ``bad``; a ``bad`` verdict may carry one tag from :data:`FEEDBACK_TAGS` naming what was wrong and ``target_index`` naming which rendered item of that answer was wrong (the third of five images). ``note`` is the reader's own words. ``now=None`` reads the wall clock, so a test can pin the row it just wrote.

A row also carries the work it owes: ``status`` (:data:`FEEDBACK_STATUSES`, ``queued`` on write), ``owner`` (the agent that claimed it) and ``ref`` (the PR number, PR URL or commit sha that fixed it). The reader's command never moves a row past ``queued``; :meth:`FeedbackRepository.update_status` is the lane agent's verb, and it refuses a ``fixed`` row without a ``ref`` so a row cannot be closed on a claim.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Optional, Protocol, runtime_checkable

__all__ = [
    "FEEDBACK_STATUSES",
    "FEEDBACK_TAGS",
    "FEEDBACK_TERMINAL_STATUSES",
    "FEEDBACK_VERDICTS",
    "FeedbackEntry",
    "FeedbackRepository",
    "ModelFeedback",
]

FEEDBACK_VERDICTS: tuple[str, ...] = ("ok", "bad")
FEEDBACK_TAGS: tuple[str, ...] = ("gambar", "layout", "kosong", "lambat", "link")
# The work a row owes, in the order it moves: nobody took it, an agent is on it, it shipped, or it
# was refused on purpose. ``fixed`` and ``wontfix`` are terminal; reopening means a new row.
FEEDBACK_STATUSES: tuple[str, ...] = ("queued", "in_progress", "fixed", "wontfix")
FEEDBACK_TERMINAL_STATUSES: tuple[str, ...] = ("fixed", "wontfix")
# The status a row is written with, and the only one ``/ui undo`` may take back.
FEEDBACK_INITIAL_STATUS = "queued"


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
    target_index: Optional[int] = None
    note: Optional[str] = None
    status: str = FEEDBACK_INITIAL_STATUS
    ref: Optional[str] = None
    owner: Optional[str] = None
    updated_ts: Optional[float] = None


@dataclass(frozen=True, slots=True)
class ModelFeedback:
    """How one model did inside the window ``/ui stats`` asks about.

    ``ok``/``bad`` are the verdicts; the four status counts say what the ``bad`` ones still owe, so
    ``/ui stats`` answers "what is queued" from the same read as "how did this model do".
    """

    model: str
    ok: int
    bad: int
    queued: int = 0
    in_progress: int = 0
    fixed: int = 0
    wontfix: int = 0

    def statuses(self) -> tuple[tuple[str, int], ...]:
        """``(status, count)`` for every status, in :data:`FEEDBACK_STATUSES` order."""
        counts = {
            "queued": self.queued,
            "in_progress": self.in_progress,
            "fixed": self.fixed,
            "wontfix": self.wontfix,
        }
        return tuple((status, counts[status]) for status in FEEDBACK_STATUSES)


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
        target_index: Optional[int] = None,
        model: Optional[str] = None,
        note: Optional[str] = None,
        now: Optional[float] = None,
    ) -> None:
        """Store one verdict, ``queued``. ``ValueError`` for a verdict outside :data:`FEEDBACK_VERDICTS`, a tag outside :data:`FEEDBACK_TAGS`, or a ``target_index`` below 1."""
        ...

    def undo_last(self, session_id: str) -> bool:
        """Remove the last row written for *session_id* while it is still ``queued``; ``False`` when the session has none or the newest one was already claimed."""
        ...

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
        """Move one row of *session_id* to *status*; the newest row unless *row_id* names one.

        The legal moves are ``queued -> in_progress`` (an agent claims it, and ``owner`` is required), ``in_progress -> queued`` (the claim is released, only by that owner, who must be named), and ``queued|in_progress -> fixed|wontfix`` (a terminal close; ``fixed`` requires a ``ref``, ``wontfix`` requires the reason in ``ref``). A close that names no ``owner`` keeps the owner the row already had rather than erasing the claim. A terminal row is never reopened: ``False``. ``ValueError`` for a status outside :data:`FEEDBACK_STATUSES` or a move that arrives without the field it needs.
        """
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
