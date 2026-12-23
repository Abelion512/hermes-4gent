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

import pytest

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

    reset_at = time.time() + reset_in
    record_learning_from_error(agent, ClassifiedError(
        reason=FailoverReason.rate_limit, status_code=429,
        error_context={"reset_at": reset_at},
    ))
    for attr in ("_auto_rotate_last_classified", "_auto_rotate_stashed_needs"):
        if hasattr(agent, attr):
            delattr(agent, attr)
    return reset_at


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
            # Production's first call of a turn arrives as 1: begin_iteration increments the
            # counter before the retry loop, so the guard never sees 0 on the real path.
            api_call_count=1,
        )
    return verdict, retry


def _drive_loop(agent, resolver):
    """Drive the real retry loop (`_run_api_retry_loop`: guard → build → call →
    check) with the downstream phases stubbed at their verdict seams. Returns
    ``(result, perform_calls)`` — the loop's terminal result (or None) and
    every `perform_api_call` invocation."""
    from agent.conversation_loop import _LoopState, _run_api_retry_loop
    from agent.turn_api_call import ApiCallVerdict
    from agent.turn_api_request import ApiRequestBuild
    from agent.turn_response_check import ResponseCheckVerdict

    perform_calls = []

    def fake_build(agent, *, api_messages, _moa_prepared_request, tools_for_api,
                   system_message, messages, original_user_message, approx_tokens,
                   total_chars, retry_count, api_call_count, api_request_id,
                   api_start_time, effective_task_id, turn_id):
        return ApiRequestBuild("fallthrough", api_messages, _moa_prepared_request,
                               tools_for_api, {}, {}, [])

    def fake_perform(agent, *, api_kwargs, _original_api_kwargs, _llm_middleware_trace,
                     _moa_prepared_request, _retry, thinking_spinner, retry_count,
                     api_call_count, api_request_id, effective_task_id, turn_id,
                     interrupted):
        perform_calls.append((agent.provider, agent.model))
        return ApiCallVerdict("fallthrough", object(), thinking_spinner, interrupted)

    def fake_check(agent, *, response, _retry, thinking_spinner, messages, api_messages,
                   api_kwargs, active_system_prompt, conversation_history, finish_reason,
                   retry_count, max_retries, compression_attempts, max_compression_attempts,
                   length_continue_retries, truncated_response_parts,
                   truncated_tool_call_retries, current_turn_user_idx, api_call_count,
                   api_request_id, api_start_time, effective_task_id, turn_id,
                   _preflight_compression_blocked, _last_preflight_pressure):
        return ResponseCheckVerdict(
            "break", thinking_spinner, messages, active_system_prompt, finish_reason,
            retry_count, compression_attempts, length_continue_retries,
            truncated_response_parts, truncated_tool_call_retries,
            _preflight_compression_blocked, _last_preflight_pressure, None)

    state = _LoopState(
        user_message="hi", system_message=None,
        original_user_message="hi", conversation_history=[], effective_task_id="t",
        turn_id="turn", _should_review_memory=False, _plugin_user_context=None,
        _ext_prefetch_cache={}, messages=[{"role": "user", "content": "hi"}],
        active_system_prompt="system", current_turn_user_idx=0,
        _preflight_compression_blocked=False, max_compression_attempts=3,
        # upstream added this required field to _LoopState; the auto-rotate
        # breaker never rides a spoken turn, so it stays empty here.
        _spoken_reply_note=None,
    )
    state._retry = SimpleNamespace(
        primary_recovery_attempted=True, restart_with_rebuilt_messages=False,
        restart_with_redirected_messages=False,
    )
    state.api_messages = []
    state.retry_count = 0
    state.max_retries = 3
    state.api_call_count = 1  # begin_iteration has already counted this call
    state.compression_attempts = 0

    with patch(
        "agent.auxiliary_client.resolve_provider_client", side_effect=resolver
    ), patch(
        "hermes_cli.model_normalize.normalize_model_for_provider",
        side_effect=lambda m, p: m,
    ), patch("agent.conversation_loop.build_api_request", fake_build), patch(
        "agent.conversation_loop.perform_api_call", fake_perform
    ), patch("agent.conversation_loop.check_api_response", fake_check):
        result = _run_api_retry_loop(agent, state)
    return result, perform_calls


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
    """Every bucket benched, end to end through the real retry loop: the
    breaker attempts the walk once, no candidate binds, the loop returns the
    existing terminal result (Task 4 machinery: exhausted copy +
    `stamp_limit_reset` reset line) and `perform_api_call` is never reached
    — a benched bucket is never called before its reset."""
    _patch_config(monkeypatch, {"fallback": {}, **_PIN_P1})
    agent = _make_agent([{
        "provider": "p1", "model": "m1",
        "base_url": "https://p1.example/v1", "api_key": "secret-bench-key",
    }])
    primary_reset = _bench(agent, reset_in=3600)
    bench_candidate = _make_agent([], provider="p1", model="m1")
    bench_candidate.base_url = "https://p1.example/v1"
    bench_candidate.api_key = "secret-bench-key"
    _bench(bench_candidate, reset_in=3600)
    resolver = _Resolver()

    with patch.object(
        agent, "_try_activate_fallback", wraps=agent._try_activate_fallback
    ) as spy:
        result, perform_calls = _drive_loop(agent, resolver)
    # The breaker attempted the walk exactly once; exhaustion is the walk's
    # verdict, not a breaker-side pre-check.
    assert spy.call_count == 1

    # End-to-end: zero perform_api_call on any route, zero candidate binds.
    assert perform_calls == []
    assert resolver.calls == []
    # The existing terminal result, produced without any API call.
    assert result is not None
    assert result["failed"] is True
    assert result["completed"] is False
    assert result["failure_reason"] == "rate_limit"
    assert result["failure_retryable"] is True
    assert result["failure_resets_at"] == pytest.approx(primary_reset, abs=2)
    assert "usage limit resets in" in result["final_response"]
    assert "Limit resets at" in result["final_response"]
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
