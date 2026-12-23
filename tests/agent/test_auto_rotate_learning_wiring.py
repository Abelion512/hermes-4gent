"""Behaviour contracts for scope-aware learning transitions (Task 2).

Pins: per-model vs whole-bucket benching, credit-billing reclassification,
model-not-found removal, no-headers success never learning ``unlimited``,
aggregator upstream strings never entering the bucket key, probe bounds,
guessed benches capped at seven days, and best-effort wiring that degrades
to legacy routing instead of crashing a turn.
"""

from __future__ import annotations

import logging
from types import SimpleNamespace

import agent.model_limit_buckets as buckets
from agent.error_classifier import ClassifiedError, FailoverReason
from agent.model_limit_buckets import (
    PROBE_MAX_OUTPUT_TOKENS,
    LearningEvent,
    apply_learning_transition,
    classify_candidate,
    fingerprint_credential,
    infer_bench_scope,
    infer_window_expiry,
    is_benched,
    learned_entry_id,
    learning_event_from_error,
    load_learned_state,
    make_bucket_id,
    make_bucket_key,
    probe_due,
    record_learning_from_error,
    record_probe_outcome,
    save_learned_state,
)

NOW = 1_000_000.0
BASE_URL = "https://api.example.com"


def _key(model="m1", **overrides):
    fields = {"provider": "p", "model": model, "base_url": BASE_URL}
    fields.update(overrides)
    return make_bucket_key(**fields)


def _classified(reason, status_code=None, error_context=None, message=""):
    return ClassifiedError(
        reason=FailoverReason(reason), status_code=status_code,
        message=message, error_context=dict(error_context or {}),
    )


def _view_for(key, entries, now=NOW):
    learned = entries.get(learned_entry_id(key, "per-model")) or entries.get(
        learned_entry_id(key, "per-account")
    )
    return classify_candidate(key, learned=learned, now=now)


def test_wrapped_output_cap_429_learns_no_bench():
    """A 429 whose body is really an output-cap rejection (clamp-repairable)
    must not learn a quota bench: benching it would make the breaker refuse
    the clamped retry on the same route."""
    classified = _classified(
        "rate_limit", status_code=429,
        message=(
            "Error code: 429 - {'error': {'message': \"[400]: max_tokens "
            "(98304) exceeds model's maximum output tokens (65536) for model "
            "deepseek-v4-flash\", 'type': 'rate_limit_error', "
            "'code': 'rate_limit_exceeded'}}"
        ),
    )
    assert learning_event_from_error(classified, _key(), now=NOW) is None


def test_model_limit_bench_leaves_siblings_eligible():
    key = _key("m1")
    classified = _classified("rate_limit", status_code=429)
    assert infer_bench_scope(classified) == "per-model"

    event = learning_event_from_error(classified, key, now=NOW)
    assert event is not None
    assert event.kind == "model_limit"
    entries = apply_learning_transition({}, event)

    entry_id = learned_entry_id(key, "per-model")
    assert entry_id.endswith(":m1")
    assert list(entries) == [entry_id]

    view_m1 = _view_for(key, entries)
    assert view_m1.label == "limited"
    assert is_benched(view_m1, NOW)

    view_m2 = _view_for(_key("m2"), entries)
    assert not is_benched(view_m2, NOW)
    assert (view_m2.label, view_m2.source) == ("unknown", "unknown")


def test_account_limit_benches_whole_bucket_not_one_model():
    key = _key("m1")
    classified = _classified(
        "billing", status_code=402, error_context={"usage_window": True},
        message="included usage window exhausted",
    )
    assert infer_bench_scope(classified) == "per-account"

    event = learning_event_from_error(classified, key, reset_at=NOW + 3600, now=NOW)
    assert event is not None
    assert event.kind == "account_limit"
    entries = apply_learning_transition({}, event)

    bucket_id = make_bucket_id(key.provider, key.base_url, key.credential_fingerprint)
    assert list(entries) == [f"{bucket_id}:"]

    for model in ("m1", "m2"):
        view = _view_for(_key(model), entries)
        assert view.label == "limited"
        assert view.benched_until == NOW + 3600
        assert is_benched(view, NOW)


def test_credit_billing_unknown_reclassifies_paid_metered():
    key = _key("m1")
    classified = _classified("billing", status_code=402)

    event = learning_event_from_error(classified, key, now=NOW)
    assert event is not None
    assert event.kind == "credit_billing_unknown"
    entries = apply_learning_transition({}, event)

    entry = entries[learned_entry_id(key, "per-model")]
    assert entry.label == "paid_metered"
    assert entry.benched_until is None
    assert entry.window_expires_at == infer_window_expiry(NOW)
    assert _view_for(key, entries).label == "paid_metered"
    # Per-model only: the sibling on the same route stays unknown.
    assert _view_for(_key("m2"), entries).label == "unknown"


def test_model_not_found_removed_from_discovery():
    key = _key("m1")
    classified = _classified("model_not_found", status_code=404)

    event = learning_event_from_error(classified, key, now=NOW)
    assert event is not None
    assert event.kind == "model_not_found"
    entries = apply_learning_transition({}, event)

    entry = entries[learned_entry_id(key, "per-model")]
    assert entry.removed_from_discovery is True
    assert entry.benched_until == NOW + 604800
    assert is_benched(_view_for(key, entries), NOW)


def test_success_without_headers_never_learns_unlimited():
    key = _key("m1")
    no_headers = LearningEvent(kind="success_no_headers", key=key, now=NOW)
    assert apply_learning_transition({}, no_headers) == {}

    limited = apply_learning_transition(
        {}, learning_event_from_error(_classified("rate_limit", 429), key, now=NOW),
    )
    unchanged = apply_learning_transition(limited, no_headers)
    assert unchanged == limited
    assert _view_for(key, unchanged).label == "limited"

    # Success WITH headers updates reset/expiry only: label and bench stay.
    with_headers = LearningEvent(
        kind="success_headers", key=key, now=NOW + 60, reset_at=NOW + 7200,
        headers_remaining=10,
    )
    updated = apply_learning_transition(limited, with_headers)
    entry = updated[learned_entry_id(key, "per-model")]
    assert entry.label == "limited"
    assert entry.reset_at == NOW + 7200
    assert entry.window_expires_at == NOW + 7200
    assert entry.benched_until == limited[learned_entry_id(key, "per-model")].benched_until

    # Success headers on a route with no learned entry create nothing.
    assert apply_learning_transition({}, with_headers) == {}


def test_upstream_string_in_body_never_changes_bucket_key():
    key = _key("m1")
    classified = _classified(
        "upstream_rate_limit", status_code=429,
        error_context={"upstream_provider": "other-vendor"},
        message='upstream model rate limited ("upstream": "other-vendor")',
    )
    event = learning_event_from_error(classified, key, now=NOW)
    assert event is not None
    assert event.kind == "model_limit"

    expected_bucket = make_bucket_id(key.provider, key.base_url, key.credential_fingerprint)
    assert make_bucket_id(event.key.provider, event.key.base_url, event.key.credential_fingerprint) == expected_bucket
    assert "other-vendor" not in event.key.provider

    entries = apply_learning_transition({}, event)
    assert list(entries) == [f"{expected_bucket}:m1"]
    assert not is_benched(_view_for(_key("m2"), entries), NOW)


def test_probe_due_bounds():
    key = _key("m1")
    assert PROBE_MAX_OUTPUT_TOKENS == 1
    assert probe_due(key, {}, NOW) is True

    probed = record_probe_outcome({}, key, ok=True, now=NOW)
    assert probe_due(key, probed, NOW) is False
    entry = probed[learned_entry_id(key, "per-model")]
    assert entry.label == "unknown"
    assert entry.last_probed_at == NOW

    limited = record_probe_outcome({}, key, ok=False, now=NOW)
    assert probe_due(key, limited, NOW) is False
    assert is_benched(_view_for(key, limited), NOW)

    paid = apply_learning_transition(
        {},
        learning_event_from_error(_classified("billing", 402), key, now=NOW),
    )
    assert probe_due(key, paid, NOW) is False


def test_guessed_bench_capped_at_seven_days():
    key = _key("m1")
    classified = _classified(
        "billing", status_code=402, error_context={"usage_window": True},
        message="usage window exhausted",
    )
    guessed = apply_learning_transition(
        {}, learning_event_from_error(classified, key, now=NOW),
    )[learned_entry_id(key, "per-account")]
    assert guessed.benched_until is not None
    assert guessed.benched_until <= NOW + 604800
    assert guessed.window_expires_at == guessed.benched_until

    stated_reset = NOW + 30 * 86400
    stated = apply_learning_transition(
        {}, learning_event_from_error(classified, key, reset_at=stated_reset, now=NOW),
    )[learned_entry_id(key, "per-account")]
    assert stated.benched_until == stated_reset
    assert stated.window_expires_at == stated_reset

    # A weekly hint from the error message guesses the full seven days, capped.
    weekly = _classified(
        "billing", status_code=402, error_context={"usage_window": True},
        message="weekly usage limit reached",
    )
    weekly_entry = apply_learning_transition(
        {}, learning_event_from_error(weekly, key, now=NOW),
    )[learned_entry_id(key, "per-account")]
    assert weekly_entry.benched_until == NOW + 604800


def test_record_learning_from_error_saves_hashed_key_only(tmp_path, monkeypatch):
    state_path = tmp_path / "model_limit_buckets.json"
    monkeypatch.setattr(buckets, "learned_state_path", lambda home=None: state_path)
    agent = SimpleNamespace(
        provider="P", model="m1", base_url="https://api.example.com/",
        api_key="sk-secret-123",
    )
    classified = _classified(
        "billing", status_code=402,
        error_context={"usage_window": True, "reset_at": NOW + 3600},
        message="usage window exhausted",
    )

    record_learning_from_error(agent, classified)

    assert b"sk-secret-123" not in state_path.read_bytes()
    loaded = load_learned_state(state_path)
    assert len(loaded) == 1
    entry = next(iter(loaded.values()))
    assert entry.key.credential_fingerprint == fingerprint_credential("sk-secret-123")
    assert entry.key.provider == "p"
    assert entry.label == "limited"
    assert entry.benched_until == NOW + 3600


def test_record_learning_from_error_failure_logs_once_and_never_raises(
    tmp_path, monkeypatch, caplog,
):
    state_path = tmp_path / "model_limit_buckets.json"
    monkeypatch.setattr(buckets, "learned_state_path", lambda home=None: state_path)
    logged = getattr(buckets, "_learning_failure_logged", None)
    if logged is not None:
        logged.clear()

    def _disk_full(entries, path=None):
        raise OSError("disk full")

    monkeypatch.setattr(buckets, "save_learned_state", _disk_full)
    agent = SimpleNamespace(
        provider="p", model="m1", base_url=BASE_URL, api_key="sk-secret-123",
    )
    classified = _classified(
        "billing", status_code=402, error_context={"usage_window": True},
    )

    with caplog.at_level(logging.WARNING, logger="agent.model_limit_buckets"):
        record_learning_from_error(agent, classified)
        record_learning_from_error(agent, classified)

    loud = [r for r in caplog.records if "model-limit learning" in r.getMessage()]
    assert len(loud) == 1
    assert "sk-secret-123" not in loud[0].getMessage()


def test_success_headers_site_records_expiry_only(tmp_path, monkeypatch):
    from agent.rate_limit_credits import RateLimitCreditsMixin

    state_path = tmp_path / "model_limit_buckets.json"
    monkeypatch.setattr(buckets, "learned_state_path", lambda home=None: state_path)
    key = _key("m1", credential_fingerprint=fingerprint_credential("sk-secret-123"))
    limited = apply_learning_transition(
        {}, learning_event_from_error(_classified("rate_limit", 429), key, now=NOW),
    )
    save_learned_state(limited, state_path)

    agent = SimpleNamespace(
        provider="p", model="m1", base_url=BASE_URL, api_key="sk-secret-123",
        _rate_limit_state=None,
    )
    response = SimpleNamespace(headers={
        "x-ratelimit-limit-tokens": "100",
        "x-ratelimit-remaining-tokens": "50",
        "x-ratelimit-reset-tokens": "3600",
    })
    RateLimitCreditsMixin._capture_rate_limits(agent, response)

    assert agent._rate_limit_state is not None
    entry = load_learned_state(state_path)[learned_entry_id(key, "per-model")]
    assert entry.label == "limited"
    assert entry.reset_at == agent._rate_limit_state.captured_at + 3600
    assert entry.window_expires_at == entry.reset_at

    # A later success without headers must not rewrite the entry.
    before = state_path.read_bytes()
    RateLimitCreditsMixin._capture_rate_limits(agent, SimpleNamespace(headers={}))
    assert state_path.read_bytes() == before


def _capture_success(tmp_path, monkeypatch, headers):
    from agent.rate_limit_credits import RateLimitCreditsMixin

    state_path = tmp_path / "model_limit_buckets.json"
    monkeypatch.setattr(buckets, "learned_state_path", lambda home=None: state_path)
    agent = SimpleNamespace(
        provider="p", model="m1", base_url=BASE_URL, api_key="sk-secret-123",
        _rate_limit_state=None,
    )
    RateLimitCreditsMixin._capture_rate_limits(agent, SimpleNamespace(headers=headers))
    return agent, state_path


def test_headers_missing_remaining_never_benches(tmp_path, monkeypatch):
    # limit+reset without remaining: absence is never evidence of zero.
    agent, state_path = _capture_success(tmp_path, monkeypatch, {
        "x-ratelimit-limit-tokens": "100",
        "x-ratelimit-reset-tokens": "3600",
    })
    assert agent._rate_limit_state is not None
    assert agent._rate_limit_state.tokens_min.remaining_present is False
    assert load_learned_state(state_path) == {}


def test_headers_genuine_zero_remaining_benches(tmp_path, monkeypatch):
    agent, state_path = _capture_success(tmp_path, monkeypatch, {
        "x-ratelimit-limit-tokens": "100",
        "x-ratelimit-remaining-tokens": "0",
        "x-ratelimit-reset-tokens": "3600",
    })
    assert agent._rate_limit_state.tokens_min.remaining_present is True
    key = _key("m1", credential_fingerprint=fingerprint_credential("sk-secret-123"))
    entry = load_learned_state(state_path)[learned_entry_id(key, "per-model")]
    assert entry.label == "limited"
    assert entry.benched_until == agent._rate_limit_state.captured_at + 3600


def test_headers_zero_remaining_never_overrides_reason_specific_learning():
    key = _key("m1")
    # Non-limit reasons learn nothing, even with a captured zero remaining.
    assert learning_event_from_error(
        _classified("auth", 401), key, headers_remaining=0, now=NOW,
    ) is None
    assert learning_event_from_error(
        _classified("overloaded", 503), key, headers_remaining=0, now=NOW,
    ) is None
    # model_not_found keeps its removed-from-discovery meaning despite stale zero.
    not_found = learning_event_from_error(
        _classified("model_not_found", 404), key, headers_remaining=0, now=NOW,
    )
    assert not_found is not None
    assert not_found.kind == "model_not_found"
    entry = apply_learning_transition({}, not_found)[learned_entry_id(key, "per-model")]
    assert entry.removed_from_discovery is True
    # 402 credit-billing stays paid_metered, not a short limited bench.
    credit = learning_event_from_error(
        _classified("billing", 402), key, headers_remaining=0, now=NOW,
    )
    assert credit is not None
    assert credit.kind == "credit_billing_unknown"
    # Limit reasons still learn headers_exhausted from a genuine zero.
    limited_headers = learning_event_from_error(
        _classified("rate_limit", 429), key, headers_remaining=0, now=NOW,
    )
    assert limited_headers is not None
    assert limited_headers.kind == "headers_exhausted"
