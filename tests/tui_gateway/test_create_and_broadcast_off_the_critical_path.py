"""The create path holds no lock for terminal work, and a global broadcast never waits on a client.

Two pieces of work sat on the critical path between a session entering the registry and the next
global event reaching a client: `_register_session_cwd` ran inside `_sessions_lock`, and
`_broadcast_global_event` waited for the loop to put each frame on the wire from the change
watcher's thread. Both now move that work off the path; neither changes what the client receives.
"""

from __future__ import annotations

import threading
import time

import pytest

from tui_gateway import server


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setattr(server, "_schedule_agent_build", lambda _sid: None)
    monkeypatch.setattr(server, "_schedule_session_cap_enforcement", lambda: None)
    yield tmp_path


def _lock_is_free_to_another_thread(timeout: float = 0.25) -> bool:
    """Whether a *different* thread can take ``_sessions_lock`` right now (RLock is re-entrant for the
    holder, so the holder itself can always re-enter — only another thread can answer this)."""
    outcome: list[bool] = []

    def probe() -> None:
        got = server._sessions_lock.acquire(timeout=timeout)
        if got:
            server._sessions_lock.release()
        outcome.append(got)

    thread = threading.Thread(target=probe, daemon=True)
    thread.start()
    thread.join(timeout + 1.0)
    return bool(outcome and outcome[0])


def test_terminal_registration_runs_outside_the_sessions_lock(home, monkeypatch):
    observed: list[bool] = []

    def probe(session):
        # While this runs, another thread must be able to take the lock: no session RPC may queue
        # behind terminal backend imports and env bridging.
        observed.append(_lock_is_free_to_another_thread())

    monkeypatch.setattr(server, "_register_session_cwd", probe)

    created = server._methods["session.create"]("rid-create", {"cols": 80})
    server._sessions.pop(created["result"]["session_id"], None)

    assert observed == [True], "terminal registration must run with _sessions_lock released"


def test_create_still_registers_the_session_cwd_once(home, monkeypatch):
    calls: list[str] = []
    monkeypatch.setattr(server, "_register_session_cwd", lambda session: calls.append(session["cwd"]))

    created = server._methods["session.create"]("rid-create", {"cols": 80})
    server._sessions.pop(created["result"]["session_id"], None)

    assert len(calls) == 1, "moving the call must not drop or duplicate it"


def _event_type(frame: dict) -> str:
    params = frame.get("params") if isinstance(frame, dict) else None
    return str((params or {}).get("type") or "")


class _RecordingTransport:
    def __init__(self, name: str, *, hang: bool = False) -> None:
        self.name = name
        self.frames: list[dict] = []
        self.waited = 0
        self._release = threading.Event()
        self.hang = hang

    def write(self, obj: dict) -> bool:
        # The blocking path a worker thread took before: it waits for the loop.
        self.waited += 1
        if self.hang:
            self._release.wait(timeout=5.0)
        self.frames.append(obj)
        return True

    def write_nowait(self, obj: dict) -> bool:
        self.frames.append(obj)
        return True


def test_a_slow_client_cannot_hold_back_the_next_global_event():
    slow = _RecordingTransport("slow", hang=True)
    fast = _RecordingTransport("fast")
    server._live_transports.clear()
    server._live_transports.update({slow, fast})
    try:
        started = time.monotonic()
        server._broadcast_global_event("sessions.changed", {"profiles": ["p"]})
        server._broadcast_global_event("platforms.changed", {})
        elapsed = time.monotonic() - started
    finally:
        slow._release.set()
        server._live_transports.clear()

    assert elapsed < 1.0, "the fan-out must not wait for a client"
    assert slow.waited == 0, "the blocking write must not be used for a global broadcast"
    assert [_event_type(frame) for frame in fast.frames] == ["sessions.changed", "platforms.changed"], (
        "the event queued behind a slow peer must still reach the healthy one"
    )


def test_a_transport_without_write_nowait_still_receives_global_events():
    legacy = _RecordingTransport("legacy")
    legacy.write_nowait = None  # type: ignore[assignment]
    server._live_transports.clear()
    server._live_transports.add(legacy)
    try:
        server._broadcast_global_event("platforms.changed", {})
    finally:
        server._live_transports.clear()

    assert [_event_type(frame) for frame in legacy.frames] == ["platforms.changed"]
    assert legacy.waited == 1, "an older transport keeps the blocking write as its fallback"
