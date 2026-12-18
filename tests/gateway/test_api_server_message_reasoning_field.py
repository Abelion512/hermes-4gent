"""Session message projections always carry ``reasoning``, empty when the row has none.

The mobile apps deserialize ``reasoning`` as a required field, so a stored assistant row that
carries no reasoning text (any non-reasoning model) must still project the key.
"""

from __future__ import annotations

from gateway.platforms.api_server import APIServerAdapter


def test_assistant_row_without_reasoning_projects_an_empty_reasoning_field():
    projected = APIServerAdapter._message_response(
        {"id": 1, "role": "assistant", "content": "Done."})

    assert projected["reasoning"] == ""


def test_assistant_row_with_reasoning_projects_it_unchanged():
    projected = APIServerAdapter._message_response(
        {"id": 1, "role": "assistant", "content": "Done.", "reasoning": "Thinking it through."})

    assert projected["reasoning"] == "Thinking it through."


def test_hidden_scaffolding_row_still_omits_reasoning():
    """Internal scaffolding reasoning stays out of the client projection."""
    projected = APIServerAdapter._message_response({
        "id": 2, "role": "assistant", "content": "internal",
        "display_kind": "hidden",
        "display_metadata": {"notification_category": "diagnostic"},
        "reasoning": "internal thinking",
    })

    assert "reasoning" not in projected
