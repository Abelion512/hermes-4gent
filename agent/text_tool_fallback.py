"""A read-only tool bridge for chat models without native tool calls."""

from __future__ import annotations

import json
import re
from typing import Any

from agent.message_sanitization import deterministic_call_id
from agent.models_dev import get_model_capabilities
from agent.tool_history_as_text import tool_history_for_request
from agent.transports.types import NormalizedResponse, build_tool_call

_READ_TODO = "todo_list"
_MAX_FRAME_CHARS = 4096
_FENCE = re.compile(r"```(?:json)?[ \t]*\r?\n(.*)\r?\n```", re.IGNORECASE | re.DOTALL)
_TEXT_ONLY = "This model cannot use native tools. Do not claim to have run a tool."
_TODO_INSTRUCTIONS = (
    ' To read the current session todo list, emit only {"tool":"todo_list","arguments":{}}. '
    "Wait for the tool result before answering. No other tools or todo changes are available."
)


def needs_text_fallback(agent: Any) -> bool:
    """Only a known-negative for the active model changes ordinary chat requests."""
    if agent.api_mode != "chat_completions" or agent.provider == "moa":
        return False
    from hermes_cli.runtime_provider_backends import _is_external_process_provider

    if _is_external_process_provider(agent.provider):
        return False
    caps = get_model_capabilities(agent.provider, agent.model)
    return caps is not None and caps.supports_tools is False


def allows_todo_read(tools: list[dict[str, Any]]) -> bool:
    return any(tool.get("function", {}).get("name") == _READ_TODO for tool in tools)


def text_only_messages(messages: list[dict[str, Any]], *, todo_read: bool) -> list[dict[str, Any]]:
    """Translate only the wire copy. Do not change session history or the cached system prompt."""
    instruction = _TEXT_ONLY + (_TODO_INSTRUCTIONS if todo_read else "")
    rendered: list[dict[str, Any]] = []
    for msg in tool_history_for_request(messages, []):
        if rendered and msg.get("role") == rendered[-1].get("role") == "assistant":
            prior_text = rendered[-1].get("content")
            text = msg.get("content")
            if isinstance(prior_text, str) and isinstance(text, str):
                rendered[-1] = {**rendered[-1], "content": prior_text + "\n" + text}
                continue
        rendered.append(msg)
    if rendered and rendered[0].get("role") in {"system", "developer"} and isinstance(rendered[0].get("content"), str):
        rendered[0] = {**rendered[0], "content": rendered[0]["content"] + "\n\n" + instruction}
    else:
        rendered.insert(0, {"role": "system", "content": instruction})
    return rendered


def _unique_object(pairs: list[tuple[str, Any]]) -> dict[str, Any]:
    obj = dict(pairs)
    if len(obj) != len(pairs):
        raise ValueError("Repeated field in text tool frame")
    return obj


def project_text_response(response: NormalizedResponse, *, todo_read: bool, complete: bool = True) -> None:
    """Allow exactly one complete, allowlisted read; nothing from malformed or native output runs."""
    if response.tool_calls:
        response.tool_calls = None
        return
    if not complete or response.finish_reason != "stop" or not todo_read:
        return
    raw = response.content
    if not isinstance(raw, str) or len(raw) > _MAX_FRAME_CHARS:
        return
    frame = raw.strip()
    if match := _FENCE.fullmatch(frame):
        frame = match[1].strip()
    if not frame.startswith("{"):
        return
    try:
        call = json.loads(frame, object_pairs_hook=_unique_object)
    except (ValueError, RecursionError):
        return
    if call != {"tool": _READ_TODO, "arguments": {}}:
        return
    response.content = None
    response.tool_calls = [build_tool_call(deterministic_call_id(_READ_TODO, "{}"), _READ_TODO, {})]
    response.finish_reason = "tool_calls"
