"""Regression tests for issue #27405.

The preflight compression gate must trigger when *either* the message
count exceeds the protected ranges OR the cheap char-based token
estimate already crosses the configured threshold. Pre-fix, only the
message-count condition was checked, so a session with a small number
of huge messages would silently skip compression and eventually hit a
hard context-overflow error.
"""

from agent.turn_context import _should_run_preflight_estimate


# Protected-range counts mirror the compressor defaults. THRESHOLD_TOKENS is an
# arbitrary test threshold passed explicitly into the helper — it is NOT the
# live runtime threshold (which is max(0.5*window, MINIMUM_CONTEXT_LENGTH) per
# model); the helper takes the threshold as a parameter so the tests are
# self-contained and independent of model metadata.
PROTECT_FIRST_N = 3
PROTECT_LAST_N = 20
THRESHOLD_TOKENS = 64_000


def _msg(content: str) -> dict:
    return {"role": "user", "content": content}


def test_few_messages_huge_content_triggers_gate():
    """The bug from #27405: 8 messages with one massive content blob."""
    # ~280K chars in one message ~= 70K tokens at 4 chars/token.
    big = "x" * 280_000
    messages = [_msg("hi")] * 7 + [_msg(big)]
    assert len(messages) <= PROTECT_FIRST_N + PROTECT_LAST_N + 1  # would fail old gate
    assert _should_run_preflight_estimate(
        messages, PROTECT_FIRST_N, PROTECT_LAST_N, THRESHOLD_TOKENS
    ) is True


def test_content_below_threshold_does_not_trigger():
    """A single message comfortably below the threshold (and few messages)
    must not trigger — the estimator stays under and the count gate is not
    tripped."""
    messages = [_msg("x" * ((THRESHOLD_TOKENS - 1000) * 4))]
    assert _should_run_preflight_estimate(
        messages, PROTECT_FIRST_N, PROTECT_LAST_N, THRESHOLD_TOKENS
    ) is False


def test_a_measured_request_over_the_threshold_triggers_the_gate():
    """A short transcript whose real request is already over the threshold.

    The rough estimate omits the system prompt and tool schemas, so a delegated child with 19
    messages and a measured 38K prompt sits far under a 12K threshold by that estimate alone and
    never reached the preflight: the schema-retry turn that followed was sent uncompacted.
    """
    messages = [_msg("hi")] * 5
    assert _should_run_preflight_estimate(
        messages, PROTECT_FIRST_N, PROTECT_LAST_N, THRESHOLD_TOKENS, THRESHOLD_TOKENS
    ) is True


def test_a_measured_request_below_the_threshold_does_not_trigger():
    """The measured count only opens the gate at the threshold, never under it."""
    messages = [_msg("hi")] * 5
    assert _should_run_preflight_estimate(
        messages, PROTECT_FIRST_N, PROTECT_LAST_N, THRESHOLD_TOKENS, THRESHOLD_TOKENS - 1
    ) is False


def test_the_preflight_gate_is_handed_the_compressors_measured_prompt(monkeypatch):
    """The gate's own tests above prove the signal; this proves the caller wires it.

    `_preflight_compression` is where a turn decides to pay for the estimate, and the value it passes
    comes from the compressor. Renaming that field, or reading it from somewhere else, would leave the
    gate above green and the turn uncompacted again — the shape this fix exists for.
    """
    from types import SimpleNamespace

    from agent.compaction.route_plan import route_plan_for_agent
    from agent.compaction.turn import preflight_flow as flow
    from agent import turn_context as _tc

    class Compressor:
        last_real_prompt_tokens = 37_985

    agent = SimpleNamespace(
        compression_enabled=True,
        context_compressor=Compressor(),
        _turn_received_provider_response=True,
        _turn_preflight_display_snapshot=None,
    )
    out = SimpleNamespace(messages=[{"role": "user", "content": "hi"}], active_system_prompt="")
    handed: list[int] = []

    monkeypatch.setattr(
        "agent.compaction.route_plan.route_plan_for_agent",
        lambda agent, compressor=None: SimpleNamespace(
            protect_first_n=3, protect_last_n=20, threshold_tokens=12_000, strategy="sync"
        ),
    )
    monkeypatch.setattr(_tc, "_review_fork_first_request_pending", lambda agent: False)

    def gate(messages, protect_first_n, protect_last_n, threshold_tokens, measured=0):
        handed.append(measured)
        return False  # stop before the estimate: this test is about the wiring, not the pass

    monkeypatch.setattr(_tc, "_should_run_preflight_estimate", gate)

    flow._preflight_compression(agent, out, None, "hi", "task-1")

    assert handed == [37_985]
    assert route_plan_for_agent  # imported above so a rename of the module path fails here, not silently
