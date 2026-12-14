"""The transcript page ships one copy of a thought, not three.

A stored assistant row keeps ``reasoning``, ``reasoning_content`` and ``reasoning_details`` because
the gateway replays all three to a thinking-mode provider. A history page does not need any of them
by default, and a page that asks for reasoning needs exactly one copy: on a real 120-row history the
three fields were 405 KB of a 634 KB response, the same text three times.
"""

from __future__ import annotations

import json
from datetime import UTC, datetime
from pathlib import Path

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from persistence.conversation.messages import NewMessage
from persistence_assembly import open_persistence, profile_scope
from tests.fixtures.storage_seed import seed_session

THOUGHT = "Consider the lock, then the retry budget. " * 120


def _ts(i: int) -> float:
    return datetime(2026, 12, 13, 10, 0, 0, tzinfo=UTC).timestamp() + i


@pytest.fixture
def reasoning_client(tmp_path, monkeypatch):
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    home = tmp_path / ".hermes"
    home.mkdir()
    monkeypatch.setenv("HERMES_HOME", str(home))
    from hermes_cli.web_routers.sessions import manage_router

    app = FastAPI()
    app.include_router(manage_router)
    with open_persistence(profile_scope(home=home)) as db:
        seed_session(db, "reasoning-sess", "desktop")
        with TestClient(app) as client:
            yield db, client


def _append_triplicated_reasoning(store, session_id: str, count: int = 3) -> None:
    rows = []
    for i in range(count):
        rows.append(NewMessage.from_live({
            "role": "user",
            "content": f"turn-{i}",
            "timestamp": _ts(i),
        }))
        rows.append(NewMessage.from_live({
            "role": "assistant",
            "content": f"answer-{i}",
            "reasoning": THOUGHT,
            "reasoning_content": THOUGHT,
            "reasoning_details": json.dumps([{"type": "thinking", "thinking": THOUGHT}]),
            "timestamp": _ts(i) + 0.5,
        }))
    store.messages.append_batch(session_id, rows)


def _page(client, query: str = "") -> dict:
    response = client.get(f"/api/sessions/reasoning-sess/messages?limit=20&order=latest{query}")
    assert response.status_code == 200
    return response.json()


def test_history_page_ships_reasoning_once_only_when_asked(reasoning_client):
    db, client = reasoning_client
    _append_triplicated_reasoning(db, "reasoning-sess")

    quiet = _page(client)
    loud = _page(client, "&include_reasoning=true")

    quiet_assistant = [row for row in quiet["messages"] if row["role"] == "assistant"]
    loud_assistant = [row for row in loud["messages"] if row["role"] == "assistant"]
    assert quiet_assistant and loud_assistant

    # Default page: no reasoning field of any spelling, so nothing to duplicate — and a marker
    # saying the row has one, so the client can fetch it when the reader opens the block.
    for row in quiet_assistant:
        for key in ("reasoning", "reasoning_content", "reasoning_details", "display_reasoning"):
            assert key not in row
        assert row["display_metadata"]["has_reasoning"] is True

    # Opted-in page: exactly one canonical field, carrying the whole thought, and no marker —
    # there is nothing left to fetch.
    for row in loud_assistant:
        assert row["reasoning"] == THOUGHT
        for key in ("reasoning_content", "reasoning_details", "display_reasoning"):
            assert key not in row
        assert "display_metadata" not in row or "has_reasoning" not in (row["display_metadata"] or {})

    # The saving is the point: three copies plus their envelopes leave the payload.
    quiet_bytes = len(json.dumps(quiet))
    loud_bytes = len(json.dumps(loud))
    assert quiet_bytes * 2 < loud_bytes


def test_a_row_without_reasoning_gets_no_marker(reasoning_client):
    """A marker on a row that has no reasoning would send the client's on-demand fetch after
    nothing, which reads worse than no Thinking block at all."""
    db, client = reasoning_client
    db.messages.append_batch("reasoning-sess", [
        NewMessage.from_live({"role": "user", "content": "hi", "timestamp": _ts(0)}),
        NewMessage.from_live({"role": "assistant", "content": "hello", "timestamp": _ts(1)}),
    ])

    assistant = [row for row in _page(client)["messages"] if row["role"] == "assistant"]
    assert len(assistant) == 1
    metadata = assistant[0].get("display_metadata")
    assert not metadata or "has_reasoning" not in metadata


def test_details_only_row_keeps_the_one_readable_form(reasoning_client):
    """A row whose only reasoning is the structured envelope keeps it: dropping it would leave the
    client nothing to render, since ``reasoningTextFromDetails`` is what reads that shape."""
    db, client = reasoning_client
    details = json.dumps([{"type": "thinking", "thinking": "Only the envelope carries this."}])
    db.messages.append_batch("reasoning-sess", [
        NewMessage.from_live({"role": "user", "content": "hi", "timestamp": _ts(0)}),
        NewMessage.from_live({
            "role": "assistant",
            "content": "hello",
            "reasoning_details": details,
            "timestamp": _ts(1),
        }),
    ])

    assistant = [row for row in _page(client)["messages"] if row["role"] == "assistant"]
    assert len(assistant) == 1
    assert assistant[0]["reasoning_details"] == details
    assert "display_reasoning" not in assistant[0]
    assert "reasoning" not in assistant[0]
    assert "reasoning_content" not in assistant[0]


def test_single_message_read_keeps_reasoning_for_the_expanded_view(reasoning_client):
    db, client = reasoning_client
    _append_triplicated_reasoning(db, "reasoning-sess", count=1)

    assistant = [row for row in _page(client)["messages"] if row["role"] == "assistant"]
    assert assistant and "reasoning" not in assistant[0]

    row_id = assistant[0]["id"]
    single = client.get(f"/api/sessions/reasoning-sess/messages/{row_id}")
    assert single.status_code == 200
    message = single.json()["message"]
    assert message["reasoning"] == THOUGHT
    assert "reasoning_content" not in message and "reasoning_details" not in message


def test_a_json_string_metadata_block_still_gets_the_marker():
    """Older rows and some backends store ``display_metadata`` as a JSON string, a shape the client
    parses (``parseDisplayMetadata``). Dropping the marker there loses the Thinking block entirely
    instead of leaving one the reader can open."""
    from hermes_cli.web_routers.sessions import _collapse_reasoning_fields

    row = _collapse_reasoning_fields(
        {"role": "assistant", "reasoning": THOUGHT, "display_metadata": '{"pinned": true}'},
        include_reasoning=False,
    )

    metadata = row["display_metadata"]
    assert isinstance(metadata, dict), metadata
    assert metadata["has_reasoning"] is True
    assert metadata["pinned"] is True
