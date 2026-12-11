"""Behaviour contracts for auto-rotate candidate chain building (Task 3).

Pins curated-first consent (tier/paid/``auto_exclude`` never block a
curated entry), tier ordering of the auto-discovered pool, the
``paid_metered`` opt-in gate, discovery-only excludes, exact legacy
degradation (empty pool / ``auto_rotate=False``), malformed-exclude
isolation, the ``capability_tier`` strict/degraded rule, and that
credentialed discovery degrades to ``[]`` on enumeration failure.
"""

from __future__ import annotations

from agent.model_limit_buckets import (
    LearnedEntry,
    capability_tier,
    learned_entry_id,
    make_bucket_key,
)
from agent.models_dev import ModelCapabilities
from hermes_cli.fallback_config import (
    bucket_view_for_entry,
    build_candidate_chain,
    discover_credentialed_candidates,
    get_fallback_chain,
)

NOW = 1_000_000.0


def _learned_map(spec):
    """{(provider, model): label} -> learned-state mapping with live windows."""
    entries = {}
    for (provider, model), label in spec.items():
        key = make_bucket_key(provider, model)
        entries[learned_entry_id(key, "per-model")] = LearnedEntry(
            key=key,
            label=label,
            bench_scope="per-model",
            learned_at=NOW,
            reset_at=None,
            benched_until=None,
            window_expires_at=NOW + 604800,
        )
    return entries


def _config(curated=(), fallback=None):
    return {
        "fallback_providers": list(curated),
        "fallback": dict(fallback or {}),
    }


def _pairs(chain):
    return [(entry["provider"], entry["model"]) for entry in chain]


def test_curated_first_then_tier_order():
    config = _config(curated=[{"provider": "z", "model": "paid"}])
    learned = _learned_map({
        ("z", "paid"): "paid_metered",
        ("p", "u"): "unlimited",
        ("p", "l"): "limited",
    })
    discovered = [
        {"provider": "p", "model": "x"},  # unknown: no pin/learned/catalog
        {"provider": "p", "model": "l"},
        {"provider": "p", "model": "u"},
    ]
    chain = build_candidate_chain(config, discovered, learned=learned, now=NOW)
    assert _pairs(chain) == [("z", "paid"), ("p", "u"), ("p", "l"), ("p", "x")]


def test_paid_metered_excluded_from_auto_pool_by_default():
    config = _config()
    learned = _learned_map({("p", "u"): "unlimited", ("p", "paid"): "paid_metered"})
    discovered = [{"provider": "p", "model": "paid"}, {"provider": "p", "model": "u"}]
    chain = build_candidate_chain(config, discovered, learned=learned, now=NOW)
    assert _pairs(chain) == [("p", "u")]


def test_paid_metered_included_when_opted_in():
    config = _config(fallback={"allow_paid_metered": True})
    learned = _learned_map({("p", "u"): "unlimited", ("p", "paid"): "paid_metered"})
    discovered = [{"provider": "p", "model": "paid"}, {"provider": "p", "model": "u"}]
    chain = build_candidate_chain(config, discovered, learned=learned, now=NOW)
    assert _pairs(chain) == [("p", "u"), ("p", "paid")]


def test_curated_paid_honoured_despite_paid_gate():
    config = _config(curated=[{"provider": "z", "model": "paid"}])
    learned = _learned_map({("z", "paid"): "paid_metered", ("p", "u"): "unlimited"})
    discovered = [{"provider": "p", "model": "u"}]
    chain = build_candidate_chain(config, discovered, learned=learned, now=NOW)
    assert _pairs(chain) == [("z", "paid"), ("p", "u")]


def test_auto_exclude_blocks_discovery_never_curated():
    config = _config(
        curated=[{"provider": "p", "model": "bad"}],
        fallback={"auto_exclude": ["p/bad"]},
    )
    discovered = [
        {"provider": "p", "model": "bad", "base_url": "http://route.example/v1"},
        {"provider": "p", "model": "good"},
    ]
    chain = build_candidate_chain(config, discovered, now=NOW)
    assert _pairs(chain) == [("p", "bad"), ("p", "good")]


def test_empty_auto_pool_degrades_to_legacy_chain():
    config = _config(curated=[{"provider": "z", "model": "one"}])
    assert build_candidate_chain(config, [], now=NOW) == get_fallback_chain(config)


def test_auto_rotate_false_is_exact_legacy_chain():
    config = _config(
        curated=[{"provider": "z", "model": "one"}],
        fallback={"auto_rotate": False},
    )
    learned = _learned_map({("p", "u"): "unlimited"})
    discovered = [{"provider": "p", "model": "u"}]
    chain = build_candidate_chain(config, discovered, learned=learned, now=NOW)
    assert chain == get_fallback_chain(config)


def test_malformed_auto_exclude_entry_never_poisons_siblings():
    config = _config(fallback={"auto_exclude": [42, "p/bad"]})
    discovered = [{"provider": "p", "model": "bad"}, {"provider": "p", "model": "good"}]
    chain = build_candidate_chain(config, discovered, now=NOW)
    assert _pairs(chain) == [("p", "good")]


def test_capability_tier_strict_and_degraded():
    full = ModelCapabilities(
        supports_tools=True, supports_vision=True, supports_reasoning=True,
        context_window=128000,
    )
    assert capability_tier(full) == "strict"
    assert capability_tier(full, needs_vision=True, needs_reasoning=True,
                             context_tokens=128000) == "strict"
    assert capability_tier(ModelCapabilities(supports_tools=False)) == "degraded"
    assert capability_tier(
        ModelCapabilities(supports_vision=None), needs_vision=True) == "degraded"
    assert capability_tier(
        ModelCapabilities(supports_reasoning=False), needs_reasoning=True) == "degraded"
    assert capability_tier(
        ModelCapabilities(context_window=1000), context_tokens=2000) == "degraded"


def test_capability_tier_none_capabilities():
    # No positive requirement beyond the tools default: catalog-unknown is
    # treated as an ordinary strict candidate; any positive need degrades.
    assert capability_tier(None) == "strict"
    assert capability_tier(None, needs_vision=True) == "degraded"
    assert capability_tier(None, needs_reasoning=True) == "degraded"
    assert capability_tier(None, context_tokens=1) == "degraded"


def test_bucket_view_pin_beats_learned_and_marks_curated():
    config = _config()
    config["model_overrides"] = {"p": {"m": {"limit_bucket": "unlimited"}}}
    learned = _learned_map({("p", "m"): "limited"})
    view = bucket_view_for_entry(
        {"provider": "p", "model": "m"}, config=config, learned=learned,
        curated=True, now=NOW,
    )
    assert (view.label, view.source, view.curated) == ("unlimited", "pin", True)


def test_discover_flattens_authenticated_provider_rows(monkeypatch):
    from hermes_cli import model_switch

    def fake_rows(**_kwargs):
        return [
            {"slug": "p", "models": ["m1", "m2"]},
            {"slug": "empty", "models": []},
            {"slug": "local", "api_url": "http://localhost:11434/v1", "models": ["lm"]},
        ]

    monkeypatch.setattr(model_switch, "list_authenticated_providers", fake_rows)
    assert discover_credentialed_candidates(_config()) == [
        {"provider": "p", "model": "m1"},
        {"provider": "p", "model": "m2"},
        {"provider": "local", "model": "lm", "base_url": "http://localhost:11434/v1"},
    ]


def test_discover_failure_degrades_to_empty(monkeypatch):
    from hermes_cli import model_switch

    def boom(**_kwargs):
        raise RuntimeError("enumeration exploded")

    monkeypatch.setattr(model_switch, "list_authenticated_providers", boom)
    assert discover_credentialed_candidates(_config()) == []
