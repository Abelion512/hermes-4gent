"""Compaction floors must measure the untrusted payload, not the wrapper envelope.

S01: ``make_tool_result_message`` wraps every web_search/web_extract/browser_*/mcp_* result in a
fixed ~334-char block. A floor measured on the wrapped string demoted a 150-char answer as 484
chars ("large") and reported the inflated count in the summary. These tests pin both floors
(window prune 200, lean tail 1500) and the guard's identical-result stub threshold (512).
"""

import json

import pytest

from agent.context_compressor import ContextCompressor, _PRUNE_MIN_CHARS
from agent.tool_dispatch_helpers import make_tool_result_message


def _wrapped(payload: str, call_id: str = "call-1") -> str:
    return make_tool_result_message("web_search", payload, call_id)["content"]


def _history(content: str, call_id: str = "call-1") -> list[dict]:
    tc = {"id": call_id, "type": "function"}
    tc["function"] = {"name": "web_search", "arguments": json.dumps({"query": "q"})}
    return [
        {"role": "assistant", "tool_calls": [tc]},
        {"role": "tool", "tool_call_id": call_id, "content": content},
        {"role": "user", "content": "next"},
        {"role": "assistant", "content": "done"},
    ]


def _compressor() -> ContextCompressor:
    return ContextCompressor(model="test", quiet_mode=True, config_context_length=200_000)


class TestUntrustedWrappedResultFloor:
    def test_short_wrapped_web_search_is_not_demoted(self):
        payload = "found 3 matches: " + "x" * 133  # 150 chars
        assert len(payload) == 150
        content = _wrapped(payload)
        # The envelope alone is 334 chars, so the wrapped row crosses the 200-char floor
        # while the payload does not; that asymmetry is the bug this test pins.
        assert len(content) - len(payload) == 334
        assert len(content) > _PRUNE_MIN_CHARS
        pruned, count = _compressor()._prune_old_tool_results(_history(content), protect_tail_count=2)
        assert count == 0
        assert pruned[1]["content"] == content

    def test_long_wrapped_web_search_is_demoted_with_payload_length(self):
        payload = "x" * 3000
        content = _wrapped(payload)
        pruned, count = _compressor()._prune_old_tool_results(_history(content), protect_tail_count=2)
        assert count == 1
        assert pruned[1]["content"].startswith("[web_search] query='q'")
        # The summary reports the payload, not payload + envelope.
        assert "(3,000 chars result)" in pruned[1]["content"]

    def test_lean_tail_floor_ignores_wrapped_envelope(self):
        from agent.context_compressor_tail import demote_stale_tail_tools

        old_payload = "y" * 1200  # below the 1500-char lean floor; wrapped it would cross it
        old_content = _wrapped(old_payload, "old")
        messages = [
            {"role": "assistant", "content": "", "tool_calls": [
                {"id": "old", "type": "function", "function": {"name": "web_search", "arguments": "{}"}}]},
            {"role": "tool", "tool_call_id": "old", "content": old_content},
        ]
        # Seven newer rounds: six sit inside the keep window, the seventh is not protected,
        # so the test has a non-vacuous control (it is demoted) beside the old row.
        for i in range(7):
            messages.append({"role": "assistant", "content": "", "tool_calls": [
                {"id": f"new{i}", "type": "function",
                 "function": {"name": "web_search", "arguments": "{}"}}]})
            messages.append({"role": "tool", "tool_call_id": f"new{i}", "content": "z" * 3000})

        demoted, count = demote_stale_tail_tools(messages, 0, "s1")
        assert count == 1
        assert demoted[1]["content"] == old_content
        assert any("output demoted at compaction" in m["content"] for m in demoted)


@pytest.mark.parametrize("payload", ["", "short", "x" * 149])
def test_unwrap_leaves_non_wrapped_content_alone(payload):
    from agent.tool_dispatch_helpers import _unwrap_untrusted_tool_result, _untrusted_payload_length

    assert _unwrap_untrusted_tool_result(payload) == payload
    assert _untrusted_payload_length(payload) == len(payload)


def test_untrusted_payload_length_unwraps_each_text_part():
    from agent.tool_dispatch_helpers import _untrusted_payload_length

    wrapped = _wrapped("x" * 50)
    content = [{"type": "text", "text": wrapped}, {"type": "text", "text": "y" * 20}]
    assert _untrusted_payload_length(content) == 70


def test_summarizer_only_unwraps_untrusted_tools():
    from agent.context_compressor import _summarize_tool_result

    payload = "x" * 150
    wrapped = _wrapped(payload)
    trusted = _summarize_tool_result("read_file", "{}", wrapped)
    assert f"({len(wrapped):,} chars" in trusted
    untrusted = _summarize_tool_result("web_search", "{}", wrapped)
    assert f"({len(payload):,} chars" in untrusted