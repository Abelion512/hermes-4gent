"""A stop that already has a recorded cause keeps it instead of being relabelled.

A real Desktop turn ended right after a tool call that had finished (it created a pull
request) with no assistant text. The loop had recorded its own exit reason, and
``finalize_turn`` overwrote it with ``pending_tool_result``: the person was told a tool
result "was still pending" when the receipt was in the transcript, and the turn was
reported ``failed`` so the gateway stopped the session.

Only a stop with no recorded cause is the silent stop the close was written for.
"""

from agent.turn_finalizer import finalize_turn

from tests.agent.test_turn_finalizer_interrupt_alternation import _StubAgent


_EXPLANATIONS = {
    "repeated_outer_errors": (
        "the turn kept failing with repeated errors and was stopped early instead of "
        "retrying forever. Check the errors above, then send `continue` to retry."
    ),
    "pending_tool_result": (
        "the turn stopped while a tool result was still pending and the model produced "
        "no follow-up text. Send `continue` to let it summarize."
    ),
}


class _ExplainingStub(_StubAgent):
    """The interrupt test's stub, with the turn-completion explainer answering."""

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


def _finalize(agent, messages, reason):
    return finalize_turn(
        agent,
        final_response=None,
        api_call_count=45,
        interrupted=False,
        failed=False,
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
    # The receipt is in the transcript: the copy must not claim a result is missing.
    assert "still pending" not in (result["final_response"] or "")


def test_unknown_cause_still_gets_the_silent_stop_close():
    agent = _ExplainingStub()
    result = _finalize(agent, _finished_tool_tail(), "unknown")

    assert result["turn_exit_reason"] == "pending_tool_result"
    assert result["failed"] is True
    assert result["final_response"]
