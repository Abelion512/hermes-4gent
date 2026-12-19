"""A projected transcript row always carries ``reasoning``, empty when the row has none.

The mobile apps deserialize ``reasoning`` as a required field on a transcript row, so a stored row
written by a non-reasoning model (or any row that predates the field) must still project the key.
A missing key fails the whole history read with "Could not read response: Missing reasoning",
rather than leaving that one row without a reasoning block.
"""

from __future__ import annotations

from tui_gateway import server


def _project(*rows: dict) -> list[dict]:
    return server._history_to_messages([dict(row) for row in rows])


def test_assistant_row_with_reasoning_keeps_it_unchanged():
    [row] = _project(
        {"role": "assistant", "content": "Done.", "reasoning": "Weighing two options."}
    )

    assert row["reasoning"] == "Weighing two options."


def test_assistant_row_without_reasoning_projects_an_empty_field():
    [row] = _project({"role": "assistant", "content": "Done."})

    assert row["reasoning"] == ""


def test_assistant_row_with_null_reasoning_projects_an_empty_field():
    [row] = _project({"role": "assistant", "content": "Done.", "reasoning": None})

    assert row["reasoning"] == ""


def test_every_projected_row_carries_the_field():
    rows = _project(
        {"role": "user", "content": "run it"},
        {
            "role": "assistant",
            "content": "",
            "tool_calls": [
                {
                    "id": "call-1",
                    "type": "function",
                    "function": {"name": "terminal", "arguments": "{}"},
                }
            ],
        },
        {"role": "tool", "content": "ok", "tool_call_id": "call-1"},
        {"role": "assistant", "content": "All set."},
    )

    assert [row["role"] for row in rows] == ["user", "tool", "assistant"]
    assert [row["reasoning"] for row in rows] == ["", "", ""]


def test_history_to_messages_keeps_reasoning_only_assistant_turn():
    # A thinking-only assistant turn (reasoning present, no visible text) is
    # persisted and recallable, but was dropped from the resumed session view
    # as "empty" -- so it vanished while the agent could still recall it from
    # the transcript. Keep it (with reasoning) so the desktop "Thinking…"
    # disclosure renders. (#44022)
    history = [
        {"role": "user", "content": "think about this"},
        {"role": "assistant", "content": "", "reasoning": "step-by-step thoughts"},
        {"role": "assistant", "content": "here is the answer"},
    ]

    assert _project(*history) == [
        {"role": "user", "text": "think about this", "reasoning": ""},
        {"role": "assistant", "text": "", "reasoning": "step-by-step thoughts"},
        {"role": "assistant", "text": "here is the answer", "reasoning": ""},
    ]


def test_history_to_messages_still_drops_empty_assistant_without_reasoning():
    # A genuinely empty assistant turn (no text, no reasoning, no tool calls)
    # remains filtered out -- the fix only spares reasoning-bearing turns.
    history = [
        {"role": "user", "content": "hi"},
        {"role": "assistant", "content": "", "reasoning": ""},
        {"role": "assistant", "content": "   "},
        {"role": "assistant", "content": "real reply"},
    ]

    assert _project(*history) == [
        {"role": "user", "text": "hi", "reasoning": ""},
        {"role": "assistant", "text": "real reply", "reasoning": ""},
    ]
