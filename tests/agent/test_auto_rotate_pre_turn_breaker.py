"""Generalised pre-turn breaker (Task 5): a non-Nous primary whose learned
bucket is benched switches before any API call on that primary; Nous keeps
its existing remaining-time branch verbatim.

Non-Nous cases drive the real guard with a real ``AIAgent`` and benches
written through the real learning path (``record_learning_from_error`` on an
agent carrying the route's real base_url/api_key), so the breaker, the walk
and the bucket-key namespace are the production ones. The Nous pin is
guard-level (same fake-agent shape as ``test_nous_rate_guard.py``): it pins
verdicts, counters and the exact terminal copy.
"""

import time
from types import SimpleNamespace
from unittest.mock import MagicMock, patch

from agent.error_classifier import FailoverReason
from run_agent import AIAgent

# Candidate pinned ``limited`` so the walk binds it without a probe.
_PIN_P1 = {"model_overrides": {"p1": {"m1": {"limit_bucket": "limited"}}}}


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


class _Resolver:
    """Stub ``resolve_provider_client`` recording every bind attempt."""

    def __init__(self):
        self.calls = []

    def __call__(self, provider, model=None, raw_codex=False, **kwargs):
        self.calls.append((provider, model))
        return _mock_client(provider, model), model


def _patch_config(monkeypatch, cfg):
    monkeypatch.setattr("hermes_cli.config.load_config", lambda: cfg)
    monkeypatch.setattr(
        "hermes_cli.fallback_config.discover_credentialed_candidates", lambda config: []
    )


def _bench(agent, *, reset_in):
    """Bench ``agent``'s route through the real learning path, as a prior
    turn's failure would. The classified stash that recording leaves on the
    agent is dropped: the prior turn's walk consumed it, so the breaker must
    see the learned bench alone."""
    from agent.error_classifier import ClassifiedError
    from agent.model_limit_buckets import record_learning_from_error

    record_learning_from_error(agent, ClassifiedError(
        reason=FailoverReason.rate_limit, status_code=429,
        error_context={"reset_at": time.time() + reset_in},
    ))
    for attr in ("_auto_rotate_last_classified", "_auto_rotate_stashed_needs"):
        if hasattr(agent, attr):
            delattr(agent, attr)


def _drive_guard(agent, resolver):
    from agent.turn_api_call import nous_rate_limit_guard

    retry = SimpleNamespace(
        primary_recovery_attempted=True, restart_with_rebuilt_messages=False,
    )
    with patch(
        "agent.auxiliary_client.resolve_provider_client", side_effect=resolver
    ), patch(
        "hermes_cli.model_normalize.normalize_model_for_provider",
        side_effect=lambda m, p: m,
    ):
        verdict = nous_rate_limit_guard(
            agent,
            _retry=retry,
            api_messages=[],
            messages=[{"role": "user", "content": "hi"}],
            conversation_history=[],
            active_system_prompt="system",
            retry_count=3,
            compression_attempts=2,
            api_call_count=7,
        )
    return verdict, retry


def test_benched_non_nous_primary_switches_before_call(monkeypatch):
    _patch_config(monkeypatch, {"fallback": {}, **_PIN_P1})
    agent = _make_agent([{"provider": "p1", "model": "m1"}])
    _bench(agent, reset_in=3600)
    resolver = _Resolver()

    verdict, retry = _drive_guard(agent, resolver)

    assert verdict.action == "break"
    assert verdict.retry_count == 0
    assert verdict.compression_attempts == 0
    assert retry.restart_with_rebuilt_messages is True
    assert retry.primary_recovery_attempted is False
    assert (agent.provider, agent.model) == ("p1", "m1")
    # Zero calls to the benched primary: the only resolution is the fallback bind.
    assert resolver.calls == [("p1", "m1")]


def test_all_pre_benched_stops_without_futile_calls(monkeypatch):
    """Every bucket benched: the breaker's walk makes zero resolver/API calls
    and activation fails, so the guard falls through to the existing
    call/error path (Task 4 owns the terminal copy) with no new terminal
    message from the breaker itself."""
    _patch_config(monkeypatch, {"fallback": {}, **_PIN_P1})
    agent = _make_agent([{
        "provider": "p1", "model": "m1",
        "base_url": "https://p1.example/v1", "api_key": "secret-bench-key",
    }])
    _bench(agent, reset_in=3600)
    bench_candidate = _make_agent([], provider="p1", model="m1")
    bench_candidate.base_url = "https://p1.example/v1"
    bench_candidate.api_key = "secret-bench-key"
    _bench(bench_candidate, reset_in=3600)
    resolver = _Resolver()

    with patch.object(
        agent, "_try_activate_fallback", wraps=agent._try_activate_fallback
    ) as spy:
        verdict, _retry = _drive_guard(agent, resolver)
    # The breaker attempted the walk exactly once; exhaustion is the walk's
    # verdict, not a breaker-side pre-check.
    assert spy.call_count == 1

    assert verdict.action == "fallthrough"
    assert verdict.result is None
    assert resolver.calls == []
    assert (agent.provider, agent.model) == ("p0", "m0")
    assert getattr(agent, "_fallback_activated", False) is False


def test_unbenched_primary_calls_normally(monkeypatch):
    _patch_config(monkeypatch, {"fallback": {}, **_PIN_P1})
    agent = _make_agent([{"provider": "p1", "model": "m1"}])
    resolver = _Resolver()

    verdict, _retry = _drive_guard(agent, resolver)

    assert verdict.action == "fallthrough"
    assert verdict.retry_count == 3
    assert verdict.compression_attempts == 2
    assert resolver.calls == []
    assert (agent.provider, agent.model) == ("p0", "m0")


def test_breaker_inactive_when_auto_rotate_false(monkeypatch):
    _patch_config(monkeypatch, {"fallback": {"auto_rotate": False}, **_PIN_P1})
    agent = _make_agent([{"provider": "p1", "model": "m1"}])
    _bench(agent, reset_in=3600)
    resolver = _Resolver()

    verdict, _retry = _drive_guard(agent, resolver)

    assert verdict.action == "fallthrough"
    assert resolver.calls == []
    assert (agent.provider, agent.model) == ("p0", "m0")


def test_min_switch_reset_seconds_still_defers_switch(monkeypatch):
    """The deferral stays owned inside ``try_activate_fallback``: the breaker
    hands it the primary's reset, a reset 30 s out under a 120 s threshold
    keeps the turn on the primary and the guard falls through."""
    _patch_config(
        monkeypatch,
        {"fallback": {"min_switch_reset_seconds": 120}, **_PIN_P1},
    )
    agent = _make_agent([{"provider": "p1", "model": "m1"}])
    _bench(agent, reset_in=30)
    resolver = _Resolver()

    with patch.object(
        agent, "_try_activate_fallback", wraps=agent._try_activate_fallback
    ) as spy:
        verdict, _retry = _drive_guard(agent, resolver)
    # The breaker attempted the walk once and the walk's own
    # ``switch_deferred_by_reset`` refused the switch.
    assert spy.call_count == 1

    assert verdict.action == "fallthrough"
    assert resolver.calls == []
    assert (agent.provider, agent.model) == ("p0", "m0")
    assert getattr(agent, "_fallback_activated", False) is False
    # Deferral returns before the walk arms any rate-limit cooldown.
    assert getattr(agent, "_rate_limited_until", None) is None


def test_nous_behaviour_preserved(monkeypatch):
    """Regression pin (green on base): the Nous remaining-time branch still
    switches with counters reset, and stops with the identical copy when no
    fallback activates."""
    from agent import nous_rate_guard
    from agent.turn_api_call import nous_rate_limit_guard
    from agent.turn_failure_copy import site_copy
    from tests.hermes_cli.anon_portal import make_jwt

    monkeypatch.setattr(
        nous_rate_guard, "active_nous_cooldown",
        lambda **kw: nous_rate_guard.NousCooldown(reset_at=time.time() + 3601),
    )
    monkeypatch.setattr("hermes_cli.anon_auth.is_anonymous_agent", lambda agent: False)
    monkeypatch.setattr("hermes_cli.anon_auth.apply_model_switch", lambda agent: None)

    msg = "Your Nous account has hit its rate limit; it resets in 1h."

    def drive(switches):
        from agent.status_output import StatusOutputMixin

        buffered, statuses = [], []
        agent = SimpleNamespace(
            provider="nous",
            model="m-nous",
            api_key=make_jwt(account_tier="paid"),
            base_url="https://inference.nousresearch.com/v1",
            log_prefix="",
            _cached_system_prompt=None,
            _buffer_vprint=buffered.append,
            _buffer_status=statuses.append,
            _try_activate_fallback=lambda: switches,
            _flush_status_buffer=lambda: None,
            _persist_session=lambda *_args: None,
        )
        agent._buffer_diagnostic_status = (
            StatusOutputMixin._buffer_diagnostic_status.__get__(agent)
        )
        retry = SimpleNamespace()
        verdict = nous_rate_limit_guard(
            agent,
            _retry=retry,
            api_messages=[],
            messages=[],
            conversation_history=[],
            active_system_prompt="system",
            retry_count=3,
            compression_attempts=2,
            api_call_count=7,
        )
        return verdict, retry, buffered, statuses

    verdict, retry, buffered, statuses = drive(True)
    assert verdict.action == "break"
    assert verdict.retry_count == 0
    assert verdict.compression_attempts == 0
    assert retry.restart_with_rebuilt_messages is True
    assert buffered == [f"⏳ {msg} Trying fallback..."]
    assert statuses == [f"⏳ {msg}"]

    verdict, _retry, _buffered, _statuses = drive(False)
    assert verdict.action == "return"
    assert verdict.result["final_response"] == f"⏳ {msg}\n\n{site_copy('nous_rate_limit')}"
    assert verdict.result["error"] == msg
    assert verdict.result["completed"] is False
    assert verdict.result["failed"] is True
