"""Offline memory recall/precision eval with a fake provider (no model, no network).

The harness measures a *retrieval policy*, not Hermes's memory: it feeds a fixed
fixture through a deterministic fake provider that implements the documented
``prefetch`` contract (``agent.memory_provider.MemoryProvider.prefetch``) and
reports recall@k / precision@k per question. Production providers (and the
real ``MemoryManager`` wiring) are not exercised here — that needs a model or a
live store, and is out of scope for an offline gate.

Run:  python -m evals.memory_recall_eval [--json out.json] [--k 5]
"""

from __future__ import annotations

import argparse
import json
import re
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any, Iterable, Optional, Sequence

from agent.memory_provider import RecallStatus, is_trivial_prompt

RECALL_LINE_RE = re.compile(r"^\[mem:(?P<id>[^\]]+)\] (?P<text>.*)$")
TOKEN_RE = re.compile(r"[a-z0-9]+")
DEFAULT_K = 5
RECENCY_HALF_LIFE_DAYS = 30.0
RECENCY_FLOOR = 0.2


@dataclass(frozen=True)
class MemoryItem:
    id: str
    text: str
    created_at: datetime
    # Optional: items sharing a key describe the same fact, so only the newest may
    # be recalled ("declining information" — an old value must not be served next
    # to a newer one as if both were current).
    conflict_key: Optional[str] = None


@dataclass(frozen=True)
class Question:
    id: str
    text: str
    relevant: tuple[str, ...] = ()


@dataclass
class Fixture:
    items: list[MemoryItem]
    questions: list[Question]

    def by_id(self) -> dict[str, MemoryItem]:
        return {item.id: item for item in self.items}


def build_fixture() -> Fixture:
    """A 20-item store and 8 questions with 1–3 relevant items each.

    Two entries are a deliberate conflict pair (same fact, different times) so
    the declining-information path is covered; the rest are ordinary recalls.
    """
    base = datetime(2026, 1, 1, tzinfo=UTC)
    items = [
        MemoryItem("m01", "The deploy pipeline runs on Fridays at 02:00 UTC.", base + timedelta(days=1)),
        MemoryItem("m02", "The staging database is postgres://staging.internal:5432/app.", base + timedelta(days=2)),
        MemoryItem("m03", "Backups are retained for 14 days, then pruned.", base + timedelta(days=3)),
        MemoryItem("m04", "The API rate limit is 600 requests per minute per key.", base + timedelta(days=4)),
        MemoryItem("m05", "The team runs on a two-week sprint cadence.", base + timedelta(days=5)),
        MemoryItem("m06", "The legacy worker uses Python 3.9 and is being migrated.", base + timedelta(days=6)),
        MemoryItem("m07", "The dashboard is served from /dashboard behind basic auth.", base + timedelta(days=7)),
        MemoryItem("m08", "Feature flags are read from environment files, not code.", base + timedelta(days=8)),
        MemoryItem("m09", "The CI cache key includes the lockfile hash.", base + timedelta(days=9)),
        MemoryItem("m10", "The alert channel is a private Slack workspace.", base + timedelta(days=10)),
        MemoryItem("m11", "On-call rotation starts Monday at 09:00 local time.", base + timedelta(days=11)),
        MemoryItem("m12", "The migration tool needs a maintenance window of 30 minutes.", base + timedelta(days=12)),
        MemoryItem("m13", "The search index is rebuilt weekly from the primary database.", base + timedelta(days=13)),
        MemoryItem("m14", "Logging goes to stdout and is collected by the platform agent.", base + timedelta(days=14)),
        MemoryItem("m15", "The release tag must match the version in pyproject.toml.", base + timedelta(days=15)),
        # Conflict pair: the same fact stated twice; only the newest should be recalled.
        MemoryItem("m16", "The retry policy is 3 attempts with exponential backoff.", base + timedelta(days=16), "retry-policy"),
        MemoryItem("m17", "The retry policy is 5 attempts with exponential backoff.", base + timedelta(days=20), "retry-policy"),
        MemoryItem("m18", "The documentation lives in the docs/ directory of the repo.", base + timedelta(days=21)),
        MemoryItem("m19", "The service endpoint is https://api.example.internal/v1.", base + timedelta(days=22)),
        MemoryItem("m20", "The on-call handover note is filed weekly.", base + timedelta(days=23)),
    ]
    questions = [
        Question("q01", "when does the deploy pipeline run", ("m01",)),
        Question("q02", "what is the staging database connection", ("m02",)),
        Question("q03", "how long are backups kept", ("m03",)),
        Question("q04", "what is the api rate limit", ("m04",)),
        Question("q05", "what is the retry policy", ("m17",)),
        Question("q06", "where does the documentation live", ("m18",)),
        Question("q07", "what is the service endpoint", ("m19",)),
        Question("q08", "who is on call and when does rotation start", ("m11", "m20")),
    ]
    return Fixture(items=items, questions=questions)


def _tokens(text: str) -> set[str]:
    return set(TOKEN_RE.findall(text.casefold()))


def _recency_weight(created_at: datetime, now: datetime) -> float:
    days = max(0.0, (now - created_at).total_seconds() / 86400)
    return max(RECENCY_FLOOR, 0.5 ** (days / RECENCY_HALF_LIFE_DAYS))


class FakeMemoryProvider:
    """Deterministic stand-in for a memory provider.

    Retrieval: token overlap with the query, weighted by recency; conflicts keep
    only the newest item per ``conflict_key``. Output is formatted as one
    ``[mem:<id>] <text>`` line per recalled item so the harness can verify that
    every line came from the store (no generated prose).
    """

    def __init__(self, items: Sequence[MemoryItem], *, k: int = DEFAULT_K,
                 now: Optional[datetime] = None) -> None:
        self.items = list(items)
        self.by_id = {item.id: item for item in self.items}
        self.k = k
        self.now = now or datetime.now(UTC)
        self._last_ids: tuple[str, ...] = ()
        self._last_text = ""
        self.prefetch_calls = 0

    # -- provider surface ---------------------------------------------------
    def prefetch(self, query: str, *, session_id: str = "") -> str:
        self.prefetch_calls += 1
        if is_trivial_prompt(query):
            self._last_ids = ()
            self._last_text = ""
            return ""
        ids = self.retrieve(query, k=self.k)
        self._last_ids = tuple(ids)
        self._last_text = "\n".join(f"[mem:{self.by_id[i].id}] {self.by_id[i].text}" for i in ids)
        return self._last_text

    def queue_prefetch(self, query: str, *, session_id: str = "") -> None:
        """Background recall is out of scope here; the next prefetch does the work."""

    def recall_status(self) -> Optional[RecallStatus]:
        return RecallStatus(provider_label="fake-memory", count=len(self._last_ids)) if self._last_ids else None

    # -- retrieval ----------------------------------------------------------
    def retrieve(self, query: str, *, k: Optional[int] = None) -> list[str]:
        limit = k or self.k
        query_tokens = _tokens(query)
        if not query_tokens:
            return []
        # Resolve conflicts first: newest wins per key, older values are not offered.
        newest_by_key: dict[str, MemoryItem] = {}
        for item in self.items:
            if item.conflict_key is None:
                continue
            current = newest_by_key.get(item.conflict_key)
            if current is None or item.created_at > current.created_at:
                newest_by_key[item.conflict_key] = item
        allowed = {item.id for item in self.items if item.conflict_key is None} | {
            item.id for item in newest_by_key.values()
        }

        scored: list[tuple[float, str]] = []
        for item in self.items:
            if item.id not in allowed:
                continue
            tokens = _tokens(item.text)
            if not tokens:
                continue
            overlap = len(query_tokens & tokens) / len(query_tokens)
            scored.append((overlap * _recency_weight(item.created_at, self.now), item.id))
        scored.sort(key=lambda pair: (-pair[0], pair[1]))
        return [item_id for _, item_id in scored[:limit]]


@dataclass
class QuestionResult:
    question_id: str
    question: str
    relevant: list[str]
    retrieved: list[str]
    recall: float
    precision: float
    skipped: bool = False
    recall_text: str = ""


def evaluate(fixture: Fixture, provider: FakeMemoryProvider, *, k: int = DEFAULT_K) -> list[QuestionResult]:
    """Run each question through the provider's real prefetch() contract.

    Trivial prompts are skipped before prefetch (the gate in
    agent.memory_provider.is_trivial_prompt), so they never reach the provider.
    """
    results: list[QuestionResult] = []
    for question in fixture.questions:
        if is_trivial_prompt(question.text):
            results.append(QuestionResult(question.id, question.text, list(question.relevant), [], 0.0, 0.0, skipped=True))
            continue
        text = provider.prefetch(question.text)
        retrieved = _ids_from_recall(text)
        relevant = list(question.relevant)
        hits = len(set(retrieved) & set(relevant))
        results.append(QuestionResult(
            question_id=question.id,
            question=question.text,
            relevant=relevant,
            retrieved=retrieved,
            recall=hits / len(relevant) if relevant else 0.0,
            precision=hits / len(retrieved) if retrieved else 0.0,
            recall_text=text,
        ))
    return results


def _ids_from_recall(text: str) -> list[str]:
    ids: list[str] = []
    for line in text.splitlines():
        match = RECALL_LINE_RE.match(line)
        if match:
            ids.append(match.group("id"))
    return ids


def summarise(results: Iterable[QuestionResult]) -> dict[str, Any]:
    rows = list(results)
    answered = [r for r in rows if not r.skipped]
    return {
        "questions": len(rows),
        "answered": len(answered),
        "skipped_trivial": len(rows) - len(answered),
        "recall_at_k": round(sum(r.recall for r in answered) / len(answered), 4) if answered else 0.0,
        "precision_at_k": round(sum(r.precision for r in answered) / len(answered), 4) if answered else 0.0,
        "questions_with_zero_recall": sum(1 for r in answered if r.recall == 0.0),
    }


def check_recall_is_derived(recall_text: str, items: Sequence[MemoryItem]) -> list[str]:
    """Every line must be a stored item verbatim — no generated or invented text."""
    by_id = {item.id: item for item in items}
    problems: list[str] = []
    for line in recall_text.splitlines():
        if not line.strip():
            continue
        match = RECALL_LINE_RE.match(line)
        if not match:
            problems.append(f"unparseable line: {line!r}")
            continue
        item = by_id.get(match.group("id"))
        if item is None:
            problems.append(f"unknown memory id: {match.group('id')}")
        elif match.group("text") != item.text:
            problems.append(f"text for {match.group('id')} was altered")
    return problems


def run_fixture(fixture: Optional[Fixture] = None, *, k: int = DEFAULT_K) -> dict[str, Any]:
    fixture = fixture or build_fixture()
    provider = FakeMemoryProvider(fixture.items, k=k)
    results = evaluate(fixture, provider, k=k)
    return {
        "k": k,
        "summary": summarise(results),
        "questions": [r.__dict__ for r in results],
        "anti_hallucination_violations": check_recall_is_derived(
            "\n".join(r.recall_text for r in results if not r.skipped),
            fixture.items,
        ),
    }


def main(argv: Optional[Sequence[str]] = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--k", type=int, default=DEFAULT_K, help="retrieval depth (default 5)")
    parser.add_argument("--json", metavar="PATH", help="write the full report as JSON")
    args = parser.parse_args(argv)

    report = run_fixture(k=args.k)
    summary = report["summary"]
    print(f"offline memory recall/precision (fake provider, k={args.k})")
    print(f"  questions: {summary['questions']}  answered: {summary['answered']}  "
          f"skipped trivial: {summary['skipped_trivial']}")
    print(f"  recall@{args.k}:    {summary['recall_at_k']:.3f}")
    print(f"  precision@{args.k}: {summary['precision_at_k']:.3f}")
    print(f"  questions with zero recall: {summary['questions_with_zero_recall']}")
    if report["anti_hallucination_violations"]:
        print("  anti-hallucination violations:")
        for problem in report["anti_hallucination_violations"]:
            print(f"    - {problem}")
    else:
        print("  anti-hallucination: every recalled line maps to a stored item")
    for row in report["questions"]:
        print(f"  {row['question_id']}: recall={row['recall']:.2f} precision={row['precision']:.2f} "
              f"retrieved={row['retrieved']} relevant={row['relevant']}")

    if args.json:
        with open(args.json, "w", encoding="utf-8") as fh:
            json.dump(report, fh, indent=2, ensure_ascii=False, default=str)
            fh.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())