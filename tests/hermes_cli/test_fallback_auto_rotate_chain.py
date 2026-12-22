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
    is_benched,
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


def test_discovered_pool_capped_per_bucket():
    """Same provider+route+credential shares one quota bucket: only the
    first representatives (tier-ranked) are kept, however long the catalog."""
    config = _config()
    discovered = [{"provider": "p", "model": f"m{i}"} for i in range(6)]
    discovered.append({"provider": "p", "model": "other-route", "base_url": "https://other.example/v1"})
    chain = build_candidate_chain(config, discovered, now=NOW)
    assert _pairs(chain) == [("p", "m0"), ("p", "m1"), ("p", "m2"), ("p", "other-route")]

def test_curated_entry_without_base_url_dedups_discovered_with_one():
    """Unresolved wildcard pin: this config assigns ``custom:local`` no
    endpoint (no ``providers:``/``custom_providers:``), so the curated empty
    base_url stays unresolved and wildcards later explicit discovered entries
    for the same provider/model in ``build_candidate_chain`` — the pair is one
    route, not two (duplicate bucket lines in `fallback list`). Configured-
    endpoint resolution is pinned separately by
    ``test_curated_without_base_url_dedups_only_at_its_configured_endpoint``."""
    config = _config(curated=[{"provider": "custom:local", "model": "m1"}])
    discovered = [
        {"provider": "custom:local", "model": "m1", "base_url": "http://localhost:20128/v1"},
        {"provider": "custom:local", "model": "m2", "base_url": "http://localhost:20128/v1"},
    ]
    chain = build_candidate_chain(config, discovered, now=NOW)
    assert _pairs(chain) == [("custom:local", "m1"), ("custom:local", "m2")]
    # The curated spelling (no base_url) keeps its slot.
    assert "base_url" not in chain[0]


def test_curated_without_base_url_dedups_only_at_its_configured_endpoint():
    """The empty-base_url wildcard narrows to config's named endpoint: a
    discovered entry at a different explicit endpoint is a distinct route
    and survives, while one at the configured endpoint dedups."""
    config = _config(curated=[{"provider": "custom:local", "model": "m1"}])
    config["custom_providers"] = [
        {"name": "Local", "base_url": "http://localhost:11434/v1", "model": "m1"},
    ]
    discovered = [
        {"provider": "custom:local", "model": "m1",
         "base_url": "http://localhost:11434/v1"},
        {"provider": "custom:local", "model": "m1",
         "base_url": "http://other.example/v1"},
    ]
    chain = build_candidate_chain(config, discovered, now=NOW)
    assert [entry.get("base_url") for entry in chain] == [
        None, "http://other.example/v1",
    ]


def test_get_fallback_chain_dedups_omitted_base_url_against_configured_endpoint():
    """Curated merge: an entry omitting base_url resolves to config's named
    endpoint, so the legacy-key spelling of that endpoint is one route;
    a different explicit endpoint stays a second slot."""
    config = {
        "custom_providers": [
            {"name": "Local", "base_url": "http://localhost:11434/v1", "model": "m1"},
        ],
        "fallback_providers": [{"provider": "custom:local", "model": "m1"}],
        "fallback_model": [
            {"provider": "custom:local", "model": "m1",
             "base_url": "http://localhost:11434/v1"},
        ],
    }
    assert len(get_fallback_chain(config)) == 1

    config["fallback_model"] = [
        {"provider": "custom:local", "model": "m1",
         "base_url": "http://other.example/v1"},
    ]
    assert len(get_fallback_chain(config)) == 2


def test_providers_dict_entry_resolves_omitted_base_url():
    """``providers:``-dict equivalent of the legacy-list case: the endpoint
    key is ``api`` (``_entry_url`` also accepts ``url``/``base_url``)."""
    config = _config(curated=[{"provider": "custom:local", "model": "m1"}])
    config["providers"] = {
        "local": {"name": "Local", "api": "http://localhost:11434/v1"},
    }
    discovered = [
        {"provider": "custom:local", "model": "m1",
         "base_url": "http://localhost:11434/v1"},
        {"provider": "custom:local", "model": "m1",
         "base_url": "http://other.example/v1"},
    ]
    chain = build_candidate_chain(config, discovered, now=NOW)
    assert [entry.get("base_url") for entry in chain] == [
        None, "http://other.example/v1",
    ]


def test_builtin_without_providers_override_stays_unresolved():
    """Built-in slug, ``providers:`` present but no override for it: config
    assigns no endpoint, so the empty entry stays unresolved. In the curated
    merge both spellings survive by design (conservative exact-only dedup);
    against discovered rows the unresolved curated entry wildcards the
    canonical explicit endpoint (one route, as before)."""
    config = {
        "providers": {"local": {"name": "Local", "api": "http://localhost:11434/v1"}},
        "fallback_providers": [{"provider": "anthropic", "model": "m1"}],
        "fallback_model": [
            {"provider": "anthropic", "model": "m1",
             "base_url": "https://api.anthropic.com/v1"},
        ],
    }
    assert len(get_fallback_chain(config)) == 2

    # Against discovered rows (config-derived, one spelling per provider) the
    # unresolved curated entry wildcards the explicit canonical endpoint.
    build_config = {
        "providers": config["providers"],
        "fallback_providers": [{"provider": "anthropic", "model": "m1"}],
    }
    chain = build_candidate_chain(
        build_config,
        [{"provider": "anthropic", "model": "m1",
          "base_url": "https://api.anthropic.com/v1"}],
        now=NOW,
    )
    assert _pairs(chain) == [("anthropic", "m1")]


def test_discovered_without_base_url_survives_behind_curated_explicit_endpoint():
    """Asymmetry pin: an unresolved discovered empty entry behind a curated
    explicit endpoint is kept — config-only resolution cannot prove it is the
    same route (built-in canonical vs explicit proxy), so it must not swallow."""
    config = _config(curated=[
        {"provider": "p", "model": "m", "base_url": "http://proxy.example/v1"},
    ])
    chain = build_candidate_chain(config, [{"provider": "p", "model": "m"}], now=NOW)
    assert [entry.get("base_url") for entry in chain] == [
        "http://proxy.example/v1", None,
    ]


def test_filtered_discovered_twin_does_not_block_distinct_endpoint_twin(monkeypatch):
    """A paid-gated empty twin (priced catalog entry) never enters the chain,
    so it must not occupy the route: the later explicit local-endpoint twin
    (bucket label ``unlimited``) survives the paid gate."""
    from agent import models_dev

    def fake_models(provider, **_kwargs):
        return {"m": {"cost": {"input": 1.0, "output": 0}}}

    monkeypatch.setattr(models_dev, "_get_provider_models", fake_models)
    discovered = [
        {"provider": "p", "model": "m"},
        {"provider": "p", "model": "m", "base_url": "http://localhost:11434/v1"},
    ]
    chain = build_candidate_chain(_config(), discovered, now=NOW)
    assert [entry.get("base_url") for entry in chain] == [
        "http://localhost:11434/v1",
    ]


def test_configured_base_url_skips_lookup_when_no_config_entry_matches(monkeypatch):
    """Pre-skip pin: a built-in slug no ``providers:``/``custom_providers:``
    entry names never reaches the full named-custom lookup (registry/plugin
    resolution on the per-turn path)."""
    from hermes_cli import runtime_provider_custom

    calls = []
    monkeypatch.setattr(
        runtime_provider_custom, "_get_named_custom_provider",
        lambda *args, **kwargs: calls.append(args) or {"base_url": "http://unused.example/v1"},
    )
    config = {
        "providers": {"local": {"name": "Local", "api": "http://localhost:11434/v1"}},
        "fallback_providers": [{"provider": "anthropic", "model": "m1"}],
    }
    assert get_fallback_chain(config) == [{"provider": "anthropic", "model": "m1"}]
    assert calls == []


def test_configured_base_url_lookup_failure_warns_and_degrades(caplog, monkeypatch):
    """Lookup failure is a warning (not silent debug) and degrades to the
    unresolved empty identity: the curated merge keeps both spellings."""
    import logging

    from hermes_cli import runtime_provider_custom

    def boom(*_args, **_kwargs):
        raise RuntimeError("lookup exploded")

    monkeypatch.setattr(runtime_provider_custom, "_get_named_custom_provider", boom)
    config = {
        "providers": {"local": {"name": "Local", "api": "http://localhost:11434/v1"}},
        "fallback_providers": [{"provider": "custom:local", "model": "m1"}],
        "fallback_model": [
            {"provider": "custom:local", "model": "m1",
             "base_url": "http://localhost:11434/v1"},
        ],
    }
    with caplog.at_level(logging.WARNING, logger="hermes_cli.fallback_config"):
        chain = get_fallback_chain(config)
    assert len(chain) == 2
    assert any(
        record.levelno == logging.WARNING
        and "named custom endpoint lookup unavailable" in record.getMessage()
        for record in caplog.records
    )


def test_scoped_chain_resolves_against_owner_config_sections():
    """``scoped_fallback_chain`` with the owner's provider sections dedups the
    configured endpoint; without them it dedups unresolved-exact (both kept)."""
    from hermes_cli.fallback_config import scoped_fallback_chain

    declared = [
        {"provider": "custom:local", "model": "m1"},
        {"provider": "custom:local", "model": "m1",
         "base_url": "http://localhost:11434/v1"},
    ]
    config = {"custom_providers": [
        {"name": "Local", "base_url": "http://localhost:11434/v1", "model": "m1"},
    ]}
    assert len(scoped_fallback_chain(None, declared, pinned=False, owner="t", config=config)) == 1
    assert len(scoped_fallback_chain(None, declared, pinned=False, owner="t")) == 2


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


def test_discover_malformed_models_rows_skipped_siblings_survive(monkeypatch):
    from hermes_cli import model_switch

    def fake_rows(**_kwargs):
        return [
            {"slug": "bad-str", "models": "m1"},  # a string is not a model list
            {"slug": "bad-int", "models": 42},
            {"slug": "good", "models": ["m1", ""]},
        ]

    monkeypatch.setattr(model_switch, "list_authenticated_providers", fake_rows)
    assert discover_credentialed_candidates(_config()) == [
        {"provider": "good", "model": "m1"},
    ]


def _learned_entry(provider, model, label, *, scope="per-model",
                   window_expires_at, benched_until=None, reset_at=None,
                   removed_from_discovery=False):
    return LearnedEntry(
        key=make_bucket_key(provider, model),
        label=label,
        bench_scope=scope,
        learned_at=NOW,
        reset_at=reset_at,
        benched_until=benched_until,
        window_expires_at=window_expires_at,
        removed_from_discovery=removed_from_discovery,
    )


def _learned_pair(per_model, bucket):
    entries = {}
    if per_model is not None:
        entries[learned_entry_id(per_model.key, "per-model")] = per_model
    if bucket is not None:
        entries[learned_entry_id(bucket.key, "per-account")] = bucket
    return entries


def test_gap_fill_default_override_stays_unknown():
    # A `_default` override only gap-fills unknown models in models.dev; the
    # resulting info carries no catalog cost data and must not label limited.
    config = _config()
    config["model_overrides"] = {"_default": {"context_window": 64000}}
    view = bucket_view_for_entry({"provider": "p", "model": "m"}, config=config, now=NOW)
    assert (view.label, view.source) == ("unknown", "unknown")


def test_verified_zero_cost_catalog_entry_is_limited(monkeypatch):
    from agent import models_dev

    def fake_models(provider, **_kwargs):
        return {"m": {"cost": {"input": 0, "output": 0}}}

    monkeypatch.setattr(models_dev, "_get_provider_models", fake_models)
    view = bucket_view_for_entry({"provider": "p", "model": "m"}, config=_config(), now=NOW)
    assert (view.label, view.source) == ("limited", "catalog")


def test_priced_catalog_entry_is_paid_metered(monkeypatch):
    from agent import models_dev

    def fake_models(provider, **_kwargs):
        return {"m": {"cost": {"input": 1.0, "output": 0}}}

    monkeypatch.setattr(models_dev, "_get_provider_models", fake_models)
    view = bucket_view_for_entry({"provider": "p", "model": "m"}, config=_config(), now=NOW)
    assert (view.label, view.source) == ("paid_metered", "catalog")


def test_expired_per_model_entry_does_not_shadow_active_bucket_bench():
    per_model = _learned_entry(
        "p", "m", "limited", window_expires_at=NOW - 10,
        benched_until=NOW - 5, reset_at=NOW - 5,
    )
    bucket = _learned_entry(
        "p", "m", "limited", scope="per-account", window_expires_at=NOW + 3600,
        benched_until=NOW + 3600, reset_at=NOW + 3600,
    )
    view = bucket_view_for_entry(
        {"provider": "p", "model": "m"}, config=_config(),
        learned=_learned_pair(per_model, bucket), now=NOW,
    )
    assert is_benched(view, NOW)
    assert view.benched_until == NOW + 3600
    assert view.reset_at == NOW + 3600
    assert (view.label, view.source) == ("limited", "learned")


def test_short_per_model_bench_does_not_shadow_longer_bucket_bench():
    per_model = _learned_entry(
        "p", "m", "unlimited", window_expires_at=NOW + 604800,
        benched_until=NOW + 60, reset_at=NOW + 60,
    )
    bucket = _learned_entry(
        "p", "m", "limited", scope="per-account", window_expires_at=NOW + 3600,
        benched_until=NOW + 3600, reset_at=NOW + 3600,
    )
    view = bucket_view_for_entry(
        {"provider": "p", "model": "m"}, config=_config(),
        learned=_learned_pair(per_model, bucket), now=NOW,
    )
    # Label precedence stays with the applicable per-model entry…
    assert (view.label, view.source) == ("unlimited", "learned")
    # …but the longest future bench/reset is surfaced, never shadowed.
    assert view.benched_until == NOW + 3600
    assert view.reset_at == NOW + 3600
    assert view.bench_scope == "per-account"


def test_removed_from_discovery_excludes_discovered_but_not_curated():
    # model_not_found learned removal: a discovered candidate whose active
    # learned entry is removed_from_discovery never enters the built chain,
    # while the same route curated by the user stays (curation is consent).
    removed = _learned_entry(
        "p", "gone", "unknown", window_expires_at=NOW + 604800,
        benched_until=NOW + 3600, removed_from_discovery=True,
    )
    learned = _learned_pair(removed, None)
    discovered = [{"provider": "p", "model": "gone"}, {"provider": "p", "model": "kept"}]

    assert _pairs(build_candidate_chain(_config(), discovered, learned=learned, now=NOW)) == [
        ("p", "kept"),
    ]

    curated_config = _config(curated=[{"provider": "p", "model": "gone"}])
    assert _pairs(build_candidate_chain(curated_config, discovered, learned=learned, now=NOW)) == [
        ("p", "gone"), ("p", "kept"),
    ]


def test_removed_from_discovery_expires_with_learned_window():
    expired = _learned_entry(
        "p", "gone", "unknown", window_expires_at=NOW - 10,
        removed_from_discovery=True,
    )
    learned = _learned_pair(expired, None)
    discovered = [{"provider": "p", "model": "gone"}]
    assert _pairs(build_candidate_chain(_config(), discovered, learned=learned, now=NOW)) == [
        ("p", "gone"),
    ]
