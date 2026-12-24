"""A stop that already has a recorded cause keeps it instead of being relabelled.

A real Desktop turn ended right after a tool call that had finished (it created a pull
request) with no assistant text. The loop had recorded its own exit reason, and
``finalize_turn`` overwrote it with ``pending_tool_result``: the person was told a tool
result "was still pending" when the receipt was in the transcript, and the turn was
reported ``failed`` so the gateway stopped the session.

Only a stop with no recorded cause is the silent stop the close was written for.
"""

from agent.turn_finalizer import finalize_turn


_EXPLANATIONS = {
    "repeated_outer_errors": (
        "the turn kept failing with repeated errors and was stopped early instead of "
        "retrying forever. Check the errors above, then send `continue` to retry."
    ),
    "rebuilt_restart_limit_exceeded": (
        "the turn kept restarting after rebuilds and was stopped early. "
        "Send `continue` to retry."
    ),
}


class _StubBudget:
    used = 1
    max_total = 90
    remaining = 89


class _StubCompressor:
    last_prompt_tokens = 0


class _LocalStub:
    """Minimal local agent surface that ``finalize_turn`` reads from."""

    _last_persistence_error_cause: str | None

    def __init__(self):
        self.max_iterations = 90
        self.iteration_budget = _StubBudget()
        self.context_compressor = _StubCompressor()
        self.model = "stub/model"
        self.provider = "stub"
        self.base_url = "http://stub"
        self.session_id = "sess-1"
        self.quiet_mode = True
        self.platform = "cli"
        self._interrupt_requested = False
        self._interrupt_message = None
        self._tool_guardrail_halt_decision = None
        self._response_was_previewed = False
        self._skill_nudge_interval = 0
        self._iters_since_skill = 0
        for attr in (
            "session_input_tokens",
            "session_output_tokens",
            "session_cache_read_tokens",
            "session_cache_write_tokens",
            "session_reasoning_tokens",
            "session_prompt_tokens",
            "session_completion_tokens",
            "session_total_tokens",
            "session_estimated_cost_usd",
        ):
            setattr(self, attr, 0)
        self.session_cost_status = "ok"
        self.session_cost_source = "stub"
        self.persisted_messages = None
        self._current_streamed_assistant_text: str | None = None

    def _save_trajectory(self, *a, **k):
        pass

    def _cleanup_task_resources(self, *a, **k):
        pass

    def _drop_trailing_empty_response_scaffolding(self, messages):
        pass

    def _persist_session(self, messages, conversation_history):
        self.persisted_messages = [dict(m) for m in messages]

    def _emit_status(self, *a, **k):
        pass

    def _safe_print(self, *a, **k):
        pass

    def _turn_completion_explainer_enabled(self):
        return False

    def _drain_pending_steer(self):
        return None

    def clear_interrupt(self):
        pass

    def _sync_external_memory_for_turn(self, **k):
        pass


class _ExplainingStub(_LocalStub):
    """The local stub, with the turn-completion explainer answering."""

    def _turn_completion_explainer_enabled(self):
        return True

    def _format_turn_completion_explanation(self, reason, persistence_cause=None, **kwargs):
        for prefix, text in _EXPLANATIONS.items():
            if str(reason).startswith(prefix):
                return text
        return ""


def _finished_tool_tail():
    """The transcript tail of a turn whose tool call completed and returned its receipt."""
    return [
        {"role": "user", "content": "commit and open the PR"},
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [{"id": "c1", "function": {"name": "terminal", "arguments": "{}"}}],
        },
        {"role": "tool", "tool_call_id": "c1", "content": '{"output": "https://example.test/pull/1", "exit_code": 0}'},
    ]


def _finalize(agent, messages, reason, *, failed=False):
    return finalize_turn(
        agent,
        final_response=None,
        api_call_count=45,
        interrupted=False,
        failed=failed,
        messages=messages,
        conversation_history=None,
        effective_task_id="task-1",
        turn_id="turn-1",
        user_message="commit and open the PR",
        original_user_message="commit and open the PR",
        _should_review_memory=False,
        _turn_exit_reason=reason,
    )


def test_recorded_cause_is_not_relabelled_as_a_pending_tool_result():
    agent = _ExplainingStub()
    result = _finalize(agent, _finished_tool_tail(), "repeated_outer_errors(boom)")

    assert result["turn_exit_reason"] == "repeated_outer_errors(boom)"
    assert result["failed"] is True
    # The receipt is in the transcript: the copy must not claim a result is missing.
    assert "still pending" not in (result["final_response"] or "")


def test_advisory_cause_keeps_failed_false_and_persists_the_explanation():
    """An advisory exit is not a failure, and its explanation must survive persistence."""
    agent = _ExplainingStub()
    messages = _finished_tool_tail()
    result = _finalize(agent, messages, "rebuilt_restart_limit_exceeded")

    assert result["turn_exit_reason"] == "rebuilt_restart_limit_exceeded"
    assert result["failed"] is False
    assert result["final_response"]
    assert "still pending" not in result["final_response"]
    assert messages[-1]["role"] == "assistant"
    assert messages[-1]["content"] == result["final_response"]
    assert agent.persisted_messages is not None
    assert agent.persisted_messages[-1]["role"] == "assistant"


def test_unexplainable_recorded_cause_is_still_not_relabelled():
    """A recorded loop exit with no explainer copy is still a recorded cause."""
    agent = _ExplainingStub()
    result = _finalize(agent, _finished_tool_tail(), "local_processing_error(boom)")

    assert result["turn_exit_reason"] == "local_processing_error(boom)"
    assert result["failed"] is False


def test_explainer_opt_out_still_uses_the_silent_stop_fallback():
    """With the explainer disabled, do not trust the formatter; keep the old fallback."""
    agent = _LocalStub()
    result = _finalize(agent, _finished_tool_tail(), "rebuilt_restart_limit_exceeded")

    assert result["turn_exit_reason"] == "pending_tool_result"
    assert result["failed"] is True
    assert result["final_response"].startswith("No reply:")


def test_session_persistence_failure_keeps_its_cause():
    agent = _ExplainingStub()
    agent._last_persistence_error_cause = "locked"
    result = _finalize(
        agent, _finished_tool_tail(), "session_persistence_failed", failed=True,
    )

    assert result["turn_exit_reason"] == "session_persistence_failed"
    assert result["failed"] is True
    assert result["failure_reason"] == "session_persistence_failed:locked"


def test_empty_cause_still_gets_the_silent_stop_close():
    agent = _ExplainingStub()
    result = _finalize(agent, _finished_tool_tail(), "")

    assert result["turn_exit_reason"] == "pending_tool_result"
    assert result["failed"] is True
    assert result["final_response"]


def test_unknown_cause_still_gets_the_silent_stop_close():
    agent = _ExplainingStub()
    result = _finalize(agent, _finished_tool_tail(), "unknown")

    assert result["turn_exit_reason"] == "pending_tool_result"
    assert result["failed"] is True
    assert result["final_response"]


def test_every_explainer_reason_is_a_known_recorded_exit():
    """A reason the explainer has copy for must also be in the recorded set.

    Otherwise the close relabels it as a pending tool result, which is the bug this
    module exists for. Reasons with no copy (guardrail_halt, local_processing_error, ...)
    are in the recorded set on purpose and are not part of this comparison.
    """
    from agent.turn_explainers import (
        _EXIT_REASON_EXPLANATIONS,
        _EXIT_REASON_PREFIX_EXPLANATIONS,
    )
    from agent.turn_finalizer import _RECORDED_LOOP_EXIT_REASONS

    explained = (
        set(_EXIT_REASON_EXPLANATIONS)
        | {prefix for prefix, _key in _EXIT_REASON_PREFIX_EXPLANATIONS}
    ) - {"pending_tool_result"}  # the close's own label, never a recorded cause
    missing = sorted(explained - _RECORDED_LOOP_EXIT_REASONS)
    assert not missing, f"reasons with copy but no recorded cause: {missing}"
