"""``message.complete`` always carries ``reasoning``, empty when the turn reasoned not at all.

The mobile apps deserialize ``reasoning`` as a required field: a payload without the key is a
malformed response ("Could not read response: Missing reasoning"). A non-reasoning model
legitimately produces no reasoning text, so the key must be present and empty rather than
absent.
"""

import contextlib
from types import SimpleNamespace

import tui_gateway.server as srv
from agent.stream_delivery import StreamDeliveryMixin


class _Agent(StreamDeliveryMixin):
    _session_title_hint = "Scratch"


def _turn(agent, text, last_reasoning=None):
    result = {"final_response": text}
    if last_reasoning is not None:
        result["last_reasoning"] = last_reasoning
    return SimpleNamespace(
        result=result, agent=agent, terminal_callback=None,
        receipt_committed=True, receipt_attempted=False, marker_key="", error_retained=False,
        error_detail="", prompt_text="ping",
    )


def _payload(monkeypatch, agent, text, last_reasoning=None):
    monkeypatch.setattr(srv, "_get_usage", lambda _agent: {})
    monkeypatch.setattr(srv, "render_message", lambda _text, _cols: None)
    monkeypatch.setattr(srv, "_clear_inflight_turn", lambda _session: None)
    session = {"pending_title": None, "session_key": "k", "history_lock": contextlib.nullcontext(), "agent": agent}
    payload, _, _ = srv._complete_turn_payload(session, _turn(agent, text, last_reasoning), None, 80)
    return payload


def test_non_reasoning_model_still_carries_an_empty_reasoning_field(monkeypatch):
    payload = _payload(monkeypatch, _Agent(), "Here is the answer.")

    assert payload["reasoning"] == ""
    assert srv._event_frame("message.complete", "sid", payload)["params"]["payload"]["reasoning"] == ""


def test_reasoning_model_carries_its_reasoning_text(monkeypatch):
    payload = _payload(monkeypatch, _Agent(), "Here is the answer.", "Weighing two options.")

    assert payload["reasoning"] == "Weighing two options."
