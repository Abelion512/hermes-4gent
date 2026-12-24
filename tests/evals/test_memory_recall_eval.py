"""S07: the offline memory eval harness — recall/precision and anti-hallucination.

The harness runs a fake provider over a fixed fixture: no model, no network and
no production provider. It measures the *retrieval policy*, not real memory
quality, and the numbers are not production metrics.
"""
from __future__ import annotations

from datetime import UTC, datetime, timedelta

from evals.memory_recall_eval import (
    FakeMemoryProvider,
    Fixture,
    MemoryItem,
    Question,
    build_fixture,
    check_recall_is_derived,
    evaluate,
    run_fixture,
)


def _item(item_id: str, text: str, days: int = 0, conflict_key: str | None = None) -> MemoryItem:
    return MemoryItem(item_id, text, datetime(2026, 1, 1, tzinfo=UTC) + timedelta(days=days),
                      conflict_key)


def test_fixture_is_well_formed():
    fixture = build_fixture()
    assert len(fixture.items) == 20
    assert len(fixture.questions) == 8
    ids = {item.id for item in fixture.items}
    for question in fixture.questions:
        assert question.relevant, question.id
        assert set(question.relevant) <= ids, question.id


def test_metrics_are_computed_exactly():
    items = [
        _item("m1", "red car parked outside"),
        _item("m2", "blue car in the garage"),
        _item("m3", "green car on the roof"),
    ]
    fixture = Fixture(items=items, questions=[Question("q1", "red car colour", ("m1",))])
    provider = FakeMemoryProvider(items, k=2)
    results = evaluate(fixture, provider, k=2)

    assert len(results) == 1
    row = results[0]
    assert row.retrieved == ["m1", "m2"]
    assert row.recall == 1.0
    assert row.precision == 0.5


def test_anti_hallucination_rejects_invented_or_unknown_lines():
    items = [_item("m1", "the real stored text")]
    assert check_recall_is_derived("[mem:m1] the real stored text", items) == []
    assert check_recall_is_derived("[mem:m1] generated filler text", items) != []
    assert check_recall_is_derived("[mem:missing] the real stored text", items) != []
    assert check_recall_is_derived("I recall that the car is red", items) != []


def test_declining_information_prefers_the_newest_item():
    items = [
        _item("old", "the retry policy is 3 attempts with exponential backoff", days=1,
              conflict_key="retry-policy"),
        _item("new", "the retry policy is 5 attempts with exponential backoff", days=10,
              conflict_key="retry-policy"),
    ]
    fixture = Fixture(items=items, questions=[Question("q1", "what is the retry policy", ("new",))])
    provider = FakeMemoryProvider(items, k=5)
    results = evaluate(fixture, provider, k=5)

    assert results[0].retrieved == ["new"]
    assert "old" not in results[0].retrieved
    assert results[0].recall == 1.0


def test_trivial_question_is_skipped_before_prefetch():
    items = [_item("m1", "red car parked outside")]
    fixture = Fixture(items=items, questions=[Question("q1", "ok", ("m1",))])
    provider = FakeMemoryProvider(items, k=5)

    results = evaluate(fixture, provider, k=5)

    assert results[0].skipped is True
    assert results[0].recall == 0.0
    assert provider.prefetch_calls == 0


def test_default_fixture_runs_clean_and_resolves_the_conflict():
    report = run_fixture()

    assert report["anti_hallucination_violations"] == []
    summary = report["summary"]
    assert summary["questions"] == 8
    assert summary["answered"] == 8
    assert summary["skipped_trivial"] == 0
    assert 0.0 <= summary["recall_at_k"] <= 1.0
    assert 0.0 <= summary["precision_at_k"] <= 1.0

    retry = next(row for row in report["questions"] if row["question_id"] == "q05")
    assert "m17" in retry["retrieved"]
    assert "m16" not in retry["retrieved"]