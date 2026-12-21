"""Auto-rotate rotation walk in the existing fallback paths (Task 4).

Fake-provider turn simulation at the activation seam: ``resolve_provider_client``
is stubbed per provider, each activated candidate is treated as either failing
with a limit error (walk continues) or succeeding (turn completes), and the
terminal ``stamp_limit_reset`` line builder is exercised on the walked agent.
Config is injected by patching ``hermes_cli.config.load_config``; learned state
lives in the conftest-sandboxed HERMES_HOME.
"""

import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from agent.error_classifier import FailoverReason
from agent.model_limit_buckets import (
    AutoRotateConfig,
    BucketView,
    filter_rotation_views,
    is_same_bucket_as_failed,
    make_bucket_id,
    make_bucket_key,
)
from agent.models_dev import ModelCapabilities
from run_agent import AIAgent

NOW = time.time()


def _mock_client(provider, model):
    mock = MagicMock()
    mock.base_url = f"https://{provider}.example/v1"
    mock.api_key = "fb-key"
    return mock


def _make_agent(chain, *, provider="p0", model="m0"):
    with (
        patch("model_tools.get_tool_definitions", return_value=[]),
        patch("model_tools.check_toolset_requirements", return_value={}),
        patch("agent.process_bootstrap.OpenAI"),
    ):
        agent = AIAgent(
            api_key="test-key",
            base_url="https://openrouter.ai/api/v1",
            quiet_mode=True,
            skip_context_files=True,
            skip_memory=True,
            fallback_model=chain,
        )
    agent.client = MagicMock()
    agent.provider = provider
    agent.model = model
    agent.base_url = "https://p0.example/v1"
    agent.api_key = "test-key"
    agent._fallback_chain = [dict(entry) for entry in chain]
    agent._fallback_index = 0
    agent._fallback_activated = False
    return agent


def _config(**fallback):
    return {"fallback": fallback}


class _Resolver:
    """Stub ``resolve_provider_client`` recording every bind attempt."""

    def __init__(self):
        self.calls = []

    def __call__(self, provider, model=None, raw_codex=False, **kwargs):
        self.calls.append((provider, model))
        return _mock_client(provider, model), model


def _activate(agent, resolver, *, reason=FailoverReason.rate_limit, reset_at=None):
    with patch(
        "agent.auxiliary_client.resolve_provider_client", side_effect=resolver
    ), patch("hermes_cli.model_normalize.normalize_model_for_provider", side_effect=lambda m, p: m):
        return agent._try_activate_fallback(reason, reset_at=reset_at)


def _simulate_turn(agent, resolver, failing, *, classified=None):
    """Walk until a non-failing candidate activates or the chain exhausts."""
    attempted = []
    if classified is not None:
        agent._auto_rotate_last_classified = classified
    while len(attempted) < 10:
        ok = _activate(agent, resolver)
        if not ok:
            return attempted, False
        attempted.append((agent.provider, agent.model))
        if (agent.provider, agent.model) not in failing:
            return attempted, True
    raise AssertionError("walk did not terminate")


def _simulate_turn_account_scope(agent, resolver, failing):
    """Walk where every failure is classified account-scoped (quota_exhausted)."""
    attempted = []
    while len(attempted) < 10:
        agent._auto_rotate_last_classified = SimpleNamespace(
            reason=FailoverReason.rate_limit, status_code=429,
            error_context={"quota_exhausted": True},
        )
        ok = _activate(agent, resolver)
        if not ok:
            return attempted, False
        attempted.append((agent.provider, agent.model))
        if (agent.provider, agent.model) not in failing:
            return attempted, True
    raise AssertionError("walk did not terminate")


def _patch_config(monkeypatch, cfg):
    monkeypatch.setattr("hermes_cli.config.load_config", lambda: cfg)
    # Deterministic empty pool unless a test overrides discovery explicitly.
    monkeypatch.setattr(
        "hermes_cli.fallback_config.discover_credentialed_candidates", lambda config: []
    )


def _view(provider, model, *, label="limited", curated=True, caps=None, benched_until=None, reset_at=None):
    key = make_bucket_key(provider, model)
    return BucketView(
        key=key,
        bucket_id=make_bucket_id(provider, "", ""),
        label=label,
        source="learned",
        reset_at=reset_at,
        benched_until=benched_until,
        capabilities=caps if caps is not None else ModelCapabilities(supports_tools=True),
        curated=curated,
    )


def test_terminal_only_after_every_candidate_tried_per_model_scope(monkeypatch):
    # Renamed from test_terminal_only_after_every_bucket_tried: per-model
    # failures bench only that model, so every candidate (not just one per
    # bucket) is attempted before the terminal verdict.
    _patch_config(monkeypatch, _config())
    chain = [
        {"provider": "p1", "model": "m1"},
        {"provider": "p1", "model": "m2"},  # same account bucket as p1/m1
        {"provider": "p2", "model": "m1"},
        {"provider": "p3", "model": "m1"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    failing = {("p1", "m1"), ("p1", "m2"), ("p2", "m1"), ("p3", "m1")}
    attempted, completed = _simulate_turn(agent, resolver, failing)
    assert completed is False
    assert attempted == [("p1", "m1"), ("p1", "m2"), ("p2", "m1"), ("p3", "m1")]


def test_success_last_in_order_completes_turn(monkeypatch):
    _patch_config(monkeypatch, _config())
    chain = [
        {"provider": "p1", "model": "m1"},
        {"provider": "p2", "model": "m1"},
        {"provider": "p3", "model": "m1"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    attempted, completed = _simulate_turn(agent, resolver, {("p1", "m1"), ("p2", "m1")})
    assert completed is True
    assert attempted == [("p1", "m1"), ("p2", "m1"), ("p3", "m1")]


def test_account_scope_failure_skips_same_bucket_siblings(monkeypatch):
    _patch_config(monkeypatch, _config())
    chain = [
        {"provider": "p1", "model": "m2"},
        {"provider": "p2", "model": "m1"},
    ]
    chain[0] = {"provider": "p1", "model": "m2",
                "base_url": "https://p1.example/v1", "api_key": "test-key"}
    agent = _make_agent(chain, provider="p1", model="m1")
    agent.base_url = "https://p1.example/v1"
    resolver = _Resolver()
    # Real wiring: learning recording stashes the classified error for the walk
    # and benches the whole account bucket under the fingerprinted key.
    from agent.error_classifier import ClassifiedError
    from agent.model_limit_buckets import record_learning_from_error

    classified = ClassifiedError(
        reason=FailoverReason.rate_limit, status_code=429,
        error_context={"quota_exhausted": True, "reset_at": NOW + 3600},
    )
    record_learning_from_error(agent, classified)
    attempted, _ = _simulate_turn(agent, resolver, {("p2", "m1")})
    assert attempted == [("p2", "m1")]
    assert ("p1", "m2") not in resolver.calls
    # The pinned scope source agrees: account scope => same bucket.
    failed = _view("p1", "m1")
    assert is_same_bucket_as_failed(_view("p1", "m2"), failed, "per-account") is True
    assert is_same_bucket_as_failed(_view("p1", "m2"), failed, "per-model") is False


def test_model_scope_failure_keeps_siblings_eligible(monkeypatch):
    _patch_config(monkeypatch, _config())
    chain = [
        {"provider": "p1", "model": "m2"},
        {"provider": "p2", "model": "m1"},
    ]
    agent = _make_agent(chain, provider="p1", model="m1")
    resolver = _Resolver()
    classified = SimpleNamespace(reason=FailoverReason.rate_limit, error_context={})
    attempted, completed = _simulate_turn(agent, resolver, set(), classified=classified)
    assert completed is True
    assert attempted == [("p1", "m2")]


def _patch_views(monkeypatch, views):
    by_key = {(v.key.provider, v.key.model): v for v in views}

    def fake_bucket_view(entry, *, config, learned=None, curated=False, now=None):
        view = by_key.get((entry.get("provider"), entry.get("model")))
        if view is not None:
            return view
        return _view(entry.get("provider") or "", entry.get("model") or "")

    monkeypatch.setattr("hermes_cli.fallback_config.bucket_view_for_entry", fake_bucket_view)


def test_strict_before_degraded_and_degraded_notice_emitted(monkeypatch):
    _patch_config(monkeypatch, _config())
    degraded = _view("pdeg", "mdeg", caps=ModelCapabilities(supports_tools=False))
    strict = _view("pstrict", "mstrict", caps=ModelCapabilities(supports_tools=True))
    _patch_views(monkeypatch, [degraded, strict])
    chain = [
        {"provider": "pdeg", "model": "mdeg"},  # degraded first in chain order
        {"provider": "pstrict", "model": "mstrict"},
    ]
    agent = _make_agent(chain)
    notices = []
    agent.status_callback = lambda kind, text: notices.append(str(text))
    resolver = _Resolver()
    attempted, completed = _simulate_turn(agent, resolver, {("pstrict", "mstrict")})
    assert completed is True
    assert attempted == [("pstrict", "mstrict"), ("pdeg", "mdeg")]
    degraded_notices = [n for n in notices if "reduced capability" in n]
    assert len(degraded_notices) == 1
    assert "pdeg/mdeg" in degraded_notices[0]


def test_degraded_never_chosen_while_strict_remains(monkeypatch):
    _patch_config(monkeypatch, _config())
    degraded = _view("pdeg", "mdeg", caps=ModelCapabilities(supports_tools=False))
    strict = _view("pstrict", "mstrict", caps=ModelCapabilities(supports_tools=True))
    _patch_views(monkeypatch, [degraded, strict])
    chain = [
        {"provider": "pdeg", "model": "mdeg"},
        {"provider": "pstrict", "model": "mstrict"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    attempted, completed = _simulate_turn(agent, resolver, set())
    assert completed is True
    assert attempted == [("pstrict", "mstrict")]
    assert resolver.calls == [("pstrict", "mstrict")]


def test_tried_set_bounds_walk_at_each_bucket_once(monkeypatch):
    # Account-scoped failures only: one attempt per bucket bounds the walk
    # and the bucket tried-set records exactly those buckets. Per-model
    # failures instead mark only the candidate (see
    # test_per_model_failure_attempts_same_bucket_sibling_next).
    _patch_config(monkeypatch, _config())
    chain = [
        {"provider": "p1", "model": "m1"},
        {"provider": "p1", "model": "m2"},
        {"provider": "p1", "model": "m3"},
        {"provider": "p2", "model": "m1"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    failing = {("p1", "m1"), ("p1", "m2"), ("p1", "m3"), ("p2", "m1")}
    attempted, completed = _simulate_turn_account_scope(agent, resolver, failing)
    assert completed is False
    assert attempted == [("p1", "m1"), ("p2", "m1")]
    # The p1 bucket (entry namespace, recorded at selection) is tried; the
    # primary's own bucket is recorded too, hence no exact-count pin.
    assert agent._auto_rotate_bucket_by_candidate[("p1", "m1")] in agent._auto_rotate_tried_bucket_ids


def test_per_model_failure_attempts_same_bucket_sibling_next(monkeypatch):
    _patch_config(monkeypatch, _config())
    chain = [
        {"provider": "p1", "model": "m1"},
        {"provider": "p1", "model": "m2"},
        {"provider": "p2", "model": "m1"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    attempted, completed = _simulate_turn(agent, resolver, {("p1", "m1")})
    assert completed is True
    assert attempted == [("p1", "m1"), ("p1", "m2")]
    # Candidate-level tried only: the shared bucket was never marked tried.
    from agent.model_limit_buckets import make_bucket_id as _bucket_id
    from agent.model_limit_buckets import tried_candidate_key

    assert _bucket_id("p1", "", "") not in agent._auto_rotate_tried_bucket_ids
    assert tried_candidate_key(make_bucket_key("p1", "m1")) in agent._auto_rotate_tried_candidate_keys


def test_max_rotations_per_turn_caps_activations(monkeypatch):
    _patch_config(monkeypatch, _config(max_rotations_per_turn=1))
    chain = [
        {"provider": "p1", "model": "m1"},
        {"provider": "p2", "model": "m1"},
        {"provider": "p3", "model": "m1"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    assert _activate(agent, resolver) is True
    assert agent._auto_rotate_activations == 1
    assert _activate(agent, resolver) is False
    assert agent._auto_rotate_activations == 1
    # Probe resolution + bind resolution for the single activation; no other bucket reached.
    assert set(resolver.calls) == {("p1", "m1")}


def test_zero_max_rotations_walks_until_exhaustion(monkeypatch):
    _patch_config(monkeypatch, _config(max_rotations_per_turn=0))
    chain = [
        {"provider": "p1", "model": "m1"},
        {"provider": "p2", "model": "m1"},
        {"provider": "p3", "model": "m1"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    failing = {("p1", "m1"), ("p2", "m1"), ("p3", "m1")}
    attempted, completed = _simulate_turn(agent, resolver, failing)
    assert completed is False
    assert attempted == [("p1", "m1"), ("p2", "m1"), ("p3", "m1")]
    assert agent._auto_rotate_activations == 3


def test_terminal_message_lists_per_bucket_resets(monkeypatch):
    _patch_config(monkeypatch, _config())
    chain = [
        {"provider": "p1", "model": "m1"},
        {"provider": "p2", "model": "m1"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    reset_at = NOW + 7200
    with patch(
        "agent.auxiliary_client.resolve_provider_client", side_effect=resolver
    ), patch("hermes_cli.model_normalize.normalize_model_for_provider", side_effect=lambda m, p: m):
        assert agent._try_activate_fallback(FailoverReason.rate_limit, reset_at=reset_at) is True
        assert agent._try_activate_fallback(FailoverReason.rate_limit, reset_at=reset_at) is True
        assert agent._try_activate_fallback(FailoverReason.rate_limit, reset_at=reset_at) is False

    from agent.turn_failure_copy import stamp_limit_reset as _stamp_limit_reset

    agent._extract_api_error_context = lambda error: {"reset_at": None}
    classified = SimpleNamespace(reason=FailoverReason.rate_limit)
    result = {"final_response": "terminal"}
    _stamp_limit_reset(result, agent, Exception("429"), classified)
    body = result["final_response"]
    assert "p0/m0 — resets " in body
    assert "p1/m1 — resets " in body
    assert "p2/m1 — resets unknown" in body


def test_pre_benched_buckets_never_called(monkeypatch):
    """Bench written through the REAL learning path (record_learning_from_error
    on an agent with a real api_key, resolved base_url) must be visible to the
    walk's candidate view and produce zero resolver calls for that bucket."""
    _patch_config(monkeypatch, _config())
    from agent.error_classifier import ClassifiedError
    from agent.model_limit_buckets import learned_state_path, record_learning_from_error

    bench_agent = _make_agent([], provider="p2", model="mbench")
    bench_agent.base_url = "https://p2.example/v1"
    bench_agent.api_key = "secret-bench-key"
    record_learning_from_error(bench_agent, ClassifiedError(
        reason=FailoverReason.rate_limit, status_code=429,
        error_context={"quota_exhausted": True, "reset_at": NOW + 3600},
    ))
    assert b"secret-bench-key" not in learned_state_path().read_bytes()
    chain = [
        {"provider": "p2", "model": "mbench",
         "base_url": "https://p2.example/v1", "api_key": "secret-bench-key"},
        {"provider": "p1", "model": "m1"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    attempted, completed = _simulate_turn(agent, resolver, set())
    assert completed is True
    assert attempted == [("p1", "m1")]
    assert ("p2", "mbench") not in resolver.calls


def test_activation_never_probes_unknown_or_paid(monkeypatch):
    """Walk activation binds directly — no ping/probe request is sent to the
    candidate before the real call decides (unknown walks learned the same
    way paid ones do: from the real call's outcome)."""
    _patch_config(monkeypatch, _config())
    clients = []
    calls = []

    def tracking(provider, model=None, raw_codex=False, **kwargs):
        mock = _mock_client(provider, model)
        clients.append(mock)
        calls.append((provider, model))
        return mock, model

    agent = _make_agent([{"provider": "pu", "model": "mu"}])
    assert _activate(agent, tracking) is True
    assert calls == [("pu", "mu")]
    assert clients and all(c.chat.completions.create.call_count == 0 for c in clients)

    clients.clear()
    calls.clear()
    _patch_views(monkeypatch, [_view("pp", "mp", label="paid_metered")])
    agent = _make_agent([{"provider": "pp", "model": "mp"}])
    assert _activate(agent, tracking) is True
    assert calls == [("pp", "mp")]
    assert clients and all(c.chat.completions.create.call_count == 0 for c in clients)


def test_auto_rotate_false_is_legacy_walk(monkeypatch):
    _patch_config(monkeypatch, _config(auto_rotate=False))
    chain = [
        {"provider": "p2", "model": "m1"},
        {"provider": "p2", "model": "m2"},
    ]
    agent = _make_agent(chain)
    resolver = _Resolver()
    attempted, completed = _simulate_turn(agent, resolver, {("p2", "m1")})
    assert completed is True
    assert attempted == [("p2", "m1"), ("p2", "m2")]  # legacy: no bucket dedupe
    assert not getattr(agent, "_auto_rotate_tried_bucket_ids", None)


def test_new_turn_after_restore_rewalks_chain(monkeypatch):
    """Turn-start restore (index 0, primary route, no fallback active) resets
    the per-turn tried-set so the next turn can walk the chain again."""
    _patch_config(monkeypatch, _config())
    chain = [{"provider": "p1", "model": "m1"}, {"provider": "p2", "model": "m1"}]
    agent = _make_agent(chain)
    resolver = _Resolver()
    failing = {("p1", "m1"), ("p2", "m1")}
    attempted, completed = _simulate_turn(agent, resolver, failing)
    assert completed is False and attempted == [("p1", "m1"), ("p2", "m1")]
    # Simulate turn-start restore_primary_runtime.
    agent.provider, agent.model = "p0", "m0"
    agent._fallback_index = 0
    agent._fallback_activated = False
    attempted2, completed2 = _simulate_turn(agent, resolver, set())
    assert completed2 is True
    assert attempted2 == [("p1", "m1")]


def test_turn_start_reset_clears_stale_auto_rotate_stash():
    agent = _make_agent([{"provider": "p1", "model": "m1"}])
    agent._auto_rotate_last_classified = SimpleNamespace(
        reason=FailoverReason.rate_limit, error_context={"quota_exhausted": True},
    )
    agent._auto_rotate_stashed_needs = (True, 12345)
    # Stub the unrelated per-turn collaborators _reset_per_turn_agent_state
    # drives, then run the real turn-start reset.
    agent._tool_guardrails = SimpleNamespace(reset_for_turn=lambda: None)
    agent._memory_store = SimpleNamespace()
    agent.api_mode = "chat_completions"
    agent._cleanup_dead_connections = lambda: False
    agent._compression_warning = None
    agent.max_iterations = 10
    from agent.turn_context import _reset_per_turn_agent_state

    _reset_per_turn_agent_state(agent)
    assert getattr(agent, "_auto_rotate_last_classified", None) is None
    assert getattr(agent, "_auto_rotate_stashed_needs", None) is None


def test_walk_reset_discards_stale_stash_from_prior_turn(monkeypatch):
    """Leftover per-turn state (tried buckets) plus a stale account-scoped
    stash at a fresh walk (index 0, primary route) must reset: the walk
    synthesizes scope from the current reason (per-model), so the
    same-bucket sibling stays eligible instead of inheriting the stale
    account scope."""
    _patch_config(monkeypatch, _config())
    chain = [
        {"provider": "p1", "model": "m2",
         "base_url": "https://p1.example/v1", "api_key": "test-key"},
        {"provider": "p2", "model": "m1"},
    ]
    agent = _make_agent(chain, provider="p1", model="m1")
    agent.base_url = "https://p1.example/v1"
    agent._auto_rotate_tried_bucket_ids = {"stale-bucket"}
    agent._auto_rotate_last_classified = SimpleNamespace(
        reason=FailoverReason.rate_limit, status_code=429,
        error_context={"quota_exhausted": True},
    )
    resolver = _Resolver()
    attempted, completed = _simulate_turn(agent, resolver, set())
    assert completed is True
    assert attempted == [("p1", "m2")]


def test_filter_rotation_views_pinned_order():
    now = NOW
    failed = _view("p1", "m1")
    strict = _view("p2", "m1", caps=ModelCapabilities(supports_tools=True))
    degraded = _view("p3", "m1", caps=ModelCapabilities(supports_tools=False))
    views = [
        _view("p1", "m2"),  # same bucket as failed (account scope)
        _view("p4", "m1", benched_until=now + 60),  # benched
        _view("p5", "m1", label="paid_metered", curated=False),  # paid gate
        _view("p6", "m1", label="paid_metered", curated=True),  # curated paid honoured
        _view("px", "m1"),  # already tried
        degraded,
        strict,
    ]
    out = filter_rotation_views(
        views,
        tried_bucket_ids={make_bucket_id("px", "", "")},
        failed=failed,
        failed_scope="per-account",
        cfg=AutoRotateConfig(),
        now=now,
    )
    assert [(v.key.provider, v.key.model) for v in out] == [
        ("p6", "m1"), ("p2", "m1"), ("p3", "m1"),
    ]
    # Opted-in paid non-curated passes the gate.
    out_paid = filter_rotation_views(
        [_view("p5", "m1", label="paid_metered", curated=False)],
        tried_bucket_ids=set(), failed=None, failed_scope=None,
        cfg=AutoRotateConfig(allow_paid_metered=True), now=now,
    )
    assert [(v.key.provider, v.key.model) for v in out_paid] == [("p5", "m1")]

    # Candidate-level tried excludes only that candidate; its same-bucket
    # sibling (different model) stays eligible.
    from agent.model_limit_buckets import tried_candidate_key

    tried_view = _view("pc", "m1")
    sibling_view = _view("pc", "m2")
    out_candidate = filter_rotation_views(
        [tried_view, sibling_view],
        tried_bucket_ids=set(),
        tried_candidate_keys={tried_candidate_key(tried_view.key)},
        failed=None, failed_scope=None, cfg=AutoRotateConfig(), now=now,
    )
    assert [(v.key.provider, v.key.model) for v in out_candidate] == [("pc", "m2")]


def test_discovered_pool_installed_and_walked(monkeypatch):
    """Real build_candidate_chain installation: a discovered-only bucket (not in
    the curated chain) is appended once and walked after curated exhaustion."""
    _patch_config(monkeypatch, {**_config(), "fallback_providers": [{"provider": "p1", "model": "m1"}]})
    monkeypatch.setattr(
        "hermes_cli.fallback_config.discover_credentialed_candidates",
        lambda config: [{"provider": "pdisc", "model": "mdisc"}],
    )
    agent = _make_agent([{"provider": "p1", "model": "m1"}])
    resolver = _Resolver()
    attempted, completed = _simulate_turn(agent, resolver, {("p1", "m1")})
    assert completed is True
    assert attempted == [("p1", "m1"), ("pdisc", "mdisc")]
    assert {"provider": "pdisc", "model": "mdisc"} in agent._fallback_chain


def test_discovered_paid_gated_but_curated_paid_walked(monkeypatch):
    """Discovered paid_metered (pin) never enters the walk; a curated paid entry
    is honoured under the same pin."""
    cfg = {
        "fallback": {},
        "fallback_providers": [{"provider": "ppay", "model": "mpay"}],
        "model_overrides": {
            "ppay": {"mpay": {"limit_bucket": "paid_metered"}},
            "pdisc2": {"mpaid2": {"limit_bucket": "paid_metered"}},
        },
    }
    _patch_config(monkeypatch, cfg)
    monkeypatch.setattr(
        "hermes_cli.fallback_config.discover_credentialed_candidates",
        lambda config: [{"provider": "pdisc2", "model": "mpaid2"}],
    )
    agent = _make_agent([{"provider": "ppay", "model": "mpay"}])
    resolver = _Resolver()
    attempted, completed = _simulate_turn(agent, resolver, set())
    assert completed is True
    assert attempted == [("ppay", "mpay")]
    assert ("pdisc2", "mpaid2") not in resolver.calls


def test_vision_need_orders_strict_before_degraded_walk(monkeypatch):
    """Real bucket_view + real turn-need derivation: with native images on the
    turn, the vision-capable candidate wins over a tools-only one appearing
    first; without images, chain order stands."""
    _patch_config(monkeypatch, _config())
    caps = {
        "mstrict": ModelCapabilities(supports_tools=True, supports_vision=True, context_window=400000),
        "mdeg": ModelCapabilities(supports_tools=True, supports_vision=None, context_window=400000),
    }
    monkeypatch.setattr(
        "agent.models_dev.get_model_capabilities",
        lambda provider, model, config=None: caps.get(model),
    )
    from tools.vision_tools_history_budget import native_turn_images

    image_message = [
        {"type": "image_url", "image_url": {"url": "https://example.com/a.png"}},
        {"type": "text", "text": "[Image attached: https://example.com/a.png]"},
    ]
    chain = [
        {"provider": "pdeg", "model": "mdeg"},
        {"provider": "pstrict", "model": "mstrict"},
    ]
    agent = _make_agent(chain)
    notices = []
    agent.status_callback = lambda kind, text: notices.append(str(text))
    resolver = _Resolver()
    with native_turn_images(image_message):
        attempted, completed = _simulate_turn(agent, resolver, {("pstrict", "mstrict")})
    assert completed is True
    assert attempted == [("pstrict", "mstrict"), ("pdeg", "mdeg")]
    assert any("reduced capability" in n and "pdeg/mdeg" in n for n in notices)

    agent2 = _make_agent(chain)
    resolver2 = _Resolver()
    attempted2, completed2 = _simulate_turn(agent2, resolver2, set())
    assert completed2 is True
    assert attempted2 == [("pdeg", "mdeg")]


def test_activation_binds_candidate_without_any_request(monkeypatch):
    """No walk probe: activation binds the candidate directly and sends no
    request; the candidate's real call (next loop iteration) decides."""
    _patch_config(monkeypatch, _config())
    clients = []

    def tracking_resolver(provider, model=None, raw_codex=False, **kwargs):
        mock = _mock_client(provider, model)
        if provider == "pbad":
            error = RuntimeError("429 real call")
            error.status_code = 429
            mock.chat.completions.create.side_effect = error
        clients.append(mock)
        return mock, model

    agent = _make_agent([{"provider": "pbad", "model": "mbad"}])
    assert _activate(agent, tracking_resolver) is True
    assert (agent.provider, agent.model) == ("pbad", "mbad")
    assert getattr(agent, "_fallback_activated", False) is True
    assert clients and all(c.chat.completions.create.call_count == 0 for c in clients)

    agent2 = _make_agent([
        {"provider": "pbad", "model": "mbad"},
        {"provider": "pgood", "model": "mgood"},
    ])
    attempted, completed = _simulate_turn(agent2, tracking_resolver, set())
    assert completed is True
    assert attempted == [("pbad", "mbad")]
    # Activation sent nothing; the candidate's own call is what fails, and that failure is
    # what the next loop iteration classifies and walks on from.
    assert agent2.client is clients[-1]
    try:
        agent2.client.chat.completions.create(model="mbad", messages=[])
    except RuntimeError as error:
        assert getattr(error, "status_code", None) == 429
    else:
        raise AssertionError("the candidate's real call should fail with the 429 the resolver set")


def test_implicit_env_credential_view_key_matches_write_key_after_env_change(monkeypatch):
    """Implicit credential (no base_url/api_key on the entry): the view key comes
    through runtime resolution, the write key from a live agent on that route.
    After an in-process env credential change both must move together."""
    from agent.model_limit_buckets import (
        _agent_bucket_key, fingerprint_credential, resolve_candidate_bucket_key,
    )
    from types import SimpleNamespace as _NS

    entry = {"provider": "openai", "model": "gpt-4o-mini"}
    monkeypatch.setenv("OPENAI_API_KEY", "key-one-111")
    key_one = resolve_candidate_bucket_key(entry)
    assert key_one.credential_fingerprint == fingerprint_credential("key-one-111")
    agent_one = _NS(provider="openai", model="gpt-4o-mini",
                    base_url=key_one.base_url, api_key="key-one-111")
    assert _agent_bucket_key(agent_one) == key_one

    monkeypatch.setenv("OPENAI_API_KEY", "key-two-222")
    key_two = resolve_candidate_bucket_key(entry)
    assert key_two.credential_fingerprint == fingerprint_credential("key-two-222")
    assert key_two != key_one
    agent_two = _NS(provider="openai", model="gpt-4o-mini",
                    base_url=key_two.base_url, api_key="key-two-222")
    assert _agent_bucket_key(agent_two) == key_two


def test_runtime_resolution_cache_key_captures_model_env_and_scope(monkeypatch):
    """Counting stub over the real runtime-resolution path: identical inputs hit
    the cache once; changing model, process env, or the profile secret scope
    each force a fresh resolution (no first-resolution-wins divergence)."""
    from agent.model_limit_buckets import resolve_candidate_bucket_key
    from agent.secret_scope import reset_secret_scope, set_secret_scope

    calls = []

    def fake_resolve(**kwargs):
        calls.append(kwargs)
        return {"provider": kwargs["requested"],
                "base_url": "https://fake.example/v1", "api_key": "k"}

    monkeypatch.setattr("hermes_cli.runtime_provider.resolve_runtime_provider", fake_resolve)
    entry = {"provider": "fakeprov", "model": "m-a"}
    resolve_candidate_bucket_key(entry)
    resolve_candidate_bucket_key(entry)
    assert len(calls) == 1

    resolve_candidate_bucket_key({**entry, "model": "m-b"})
    assert len(calls) == 2

    monkeypatch.setenv("FAKEPROV_CREDENTIAL", "changed")
    resolve_candidate_bucket_key(entry)
    assert len(calls) == 3

    token = set_secret_scope({"FAKEPROV_CREDENTIAL": "scoped"})
    try:
        resolve_candidate_bucket_key(entry)
        assert len(calls) == 4
    finally:
        reset_secret_scope(token)


def test_runtime_resolution_reresolves_on_frozen_config_change(monkeypatch):
    """Frozen-config dimension: inside frozen_runtime_config the resolution is
    keyed to that frozen config; leaving it (or entering a different one) must
    re-resolve, while the same frozen config hits the cache."""
    from agent.model_limit_buckets import resolve_candidate_bucket_key
    from hermes_cli.runtime_provider import frozen_runtime_config

    calls = []

    def fake_resolve(**kwargs):
        calls.append(kwargs)
        return {"provider": kwargs["requested"],
                "base_url": "https://fake.example/v1", "api_key": "k"}

    monkeypatch.setattr("hermes_cli.runtime_provider.resolve_runtime_provider", fake_resolve)
    entry = {"provider": "fakeprov", "model": "m-a"}

    with frozen_runtime_config({"providers": {"fakeprov": {"base_url": "https://frozen.example/v1"}}}):
        resolve_candidate_bucket_key(entry)
        resolve_candidate_bucket_key(entry)
        assert len(calls) == 1  # same frozen config: cache hit

    resolve_candidate_bucket_key(entry)  # frozen left: must re-resolve
    assert len(calls) == 2

    with frozen_runtime_config({"providers": {"fakeprov": {"base_url": "https://other.example/v1"}}}):
        resolve_candidate_bucket_key(entry)
        assert len(calls) == 3


def test_frozen_config_view_key_reflects_new_config_credential(monkeypatch):
    """Through the runtime path: a frozen config supplying the credential/base
    produces a view key for THAT config; after leaving the frozen context the
    key falls back instead of serving the frozen resolution from cache."""
    from agent.model_limit_buckets import fingerprint_credential, resolve_candidate_bucket_key
    from hermes_cli.runtime_provider import frozen_runtime_config

    def fake_resolve(**kwargs):
        from hermes_cli.runtime_provider import load_config

        provider_cfg = (load_config().get("providers") or {}).get("fakeprov") or {}
        return {"provider": kwargs["requested"],
                "base_url": provider_cfg.get("base_url") or "https://live.example/v1",
                "api_key": provider_cfg.get("api_key") or "live-key"}

    monkeypatch.setattr("hermes_cli.runtime_provider.resolve_runtime_provider", fake_resolve)
    entry = {"provider": "fakeprov", "model": "m-a"}

    with frozen_runtime_config({"providers": {"fakeprov": {
        "api_key": "frozen-key-1", "base_url": "https://frozen1.example/v1"}}}):
        frozen_key = resolve_candidate_bucket_key(entry)
    assert frozen_key.credential_fingerprint == fingerprint_credential("frozen-key-1")
    assert frozen_key.base_url == "https://frozen1.example/v1"

    live_key = resolve_candidate_bucket_key(entry)
    assert live_key.credential_fingerprint == fingerprint_credential("live-key")
    assert live_key.base_url == "https://live.example/v1"
    assert live_key != frozen_key


def test_runtime_resolution_reresolves_on_live_config_change(monkeypatch, tmp_path):
    """Live config.yaml dimension: rewriting the profile config file (same home)
    changes the load_config file signature and must re-resolve."""
    from agent.model_limit_buckets import resolve_candidate_bucket_key

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    (tmp_path / "config.yaml").write_text("providers: {}\n")

    calls = []

    def fake_resolve(**kwargs):
        calls.append(kwargs)
        return {"provider": kwargs["requested"],
                "base_url": "https://fake.example/v1", "api_key": "k"}

    monkeypatch.setattr("hermes_cli.runtime_provider.resolve_runtime_provider", fake_resolve)
    entry = {"provider": "fakeprov", "model": "m-a"}
    resolve_candidate_bucket_key(entry)
    resolve_candidate_bucket_key(entry)
    assert len(calls) == 1

    (tmp_path / "config.yaml").write_text(
        "providers:\n  fakeprov:\n    base_url: https://changed.example/v1\n"
    )
    resolve_candidate_bucket_key(entry)
    assert len(calls) == 2
