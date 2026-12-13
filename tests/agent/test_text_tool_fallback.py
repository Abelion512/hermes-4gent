"""Drive Hermes and a tool-less Chat Completions endpoint over local HTTP."""

from itertools import pairwise

import pytest

from hermes_constants import get_hermes_home

from run_agent import AIAgent
from tests.fakes.fake_llm_provider import Error, FakeLLMServer, Text, ToolCall, write_hermes_home

_CONFIG = """\
model_overrides:
  custom:
    fake-model:
      supports_tools: false
      timeout_seconds: 3
tools:
  tool_search:
    enabled: 'off'
"""


def _agent(server):
    write_hermes_home(get_hermes_home(), server.base_url, extra_config=_CONFIG)
    return AIAgent(base_url=server.base_url, api_key="sk-fake-e2e", provider="custom", model="fake-model",
                   enabled_toolsets=["todo"], quiet_mode=True, skip_context_files=True, skip_memory=True,
                   max_iterations=4)


def test_text_only_model_reads_its_todo_list():
    call = ' \n```json\n{"tool":"todo_list", "arguments":{}}\n```\n'
    answer = "You have one pending todo."

    def respond(record):
        body = record["body"]
        if body.get("stream"):
            return Error(400, "Does not support streaming")
        if any("[Tool result " in str(m.get("content")) for m in body["messages"]):
            roles = [m["role"] for m in body["messages"] if m["role"] != "system"]
            return Text(answer) if all(a != b for a, b in pairwise(roles)) else Error(400, "Repeated role")
        if any('emit only {"tool":"todo_list","arguments":{}}' in str(m.get("content")) for m in body["messages"]):
            return Text(call)
        return Text("Auxiliary response.")

    with FakeLLMServer(script=[Error(400, "Does not support tools")], aux=respond) as server:
        agent = _agent(server)
        agent._todo_store.write([{"id": "one", "content": "Count me", "status": "pending"}])
        emitted = []
        agent.stream_delta_callback = emitted.append
        result = agent.run_conversation("Use my todo list and tell me how many items are pending.")

    assert server.main_requests() == []
    assert result["final_response"] == answer, result
    assert all(m["role"] != "tool" and "tool_calls" not in m
               for body in server.aux_requests() for m in body["messages"])
    tool_rows = [m for m in result["messages"] if m["role"] == "tool"]
    assert len(tool_rows) == 1 and '"pending": 1' in tool_rows[0]["content"]
    assert not any('"tool":"todo_list"' in text for text in emitted if text)


@pytest.mark.parametrize("invalid", [Text('{"tool":"todo_list","arguments":{"todos":[]}}'),
                                     Text('Quoted example: {"tool":"todo_list","arguments":{}}'),
                                     Text('{"tool":"todo_list","arguments":{'),
                                     Text('{"tool":"todo_list","tool":"todo_list","arguments":{}}'),
                                     ToolCall("todo_list", {"todos": []}, text="Do not change my list.")])
def test_invalid_text_does_not_dispatch_a_tool(invalid):
    with FakeLLMServer(script=[Error(400, "Does not support tools")], aux=[invalid]) as server:
        agent = _agent(server)
        initial = [{"id": "one", "content": "Keep me", "status": "pending"}]
        agent._todo_store.write(initial)
        result = agent.run_conversation("What is on my todo list?")

    assert server.main_requests() == []
    assert agent._todo_store.read() == initial
    assert not any(m["role"] == "tool" for m in result["messages"])
