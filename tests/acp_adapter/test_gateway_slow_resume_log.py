"""Gateway-side logging for a slow session.resume."""

import asyncio
import logging

import pytest

from acp_adapter import gateway_server
from acp_adapter.gateway_server import GatewayACPAgent


class _FakeClient:
    def __init__(self, delay=0.0, clock=None):
        self.delay = delay
        self.clock = clock
        self.calls = []

    async def rpc(self, method, **params):
        self.calls.append((method, params))
        if self.clock is not None:
            self.clock.advance(self.delay)
        elif self.delay:
            await asyncio.sleep(self.delay)
        return {"ok": True}


class _Clock:
    """Monotone fake clock: ``_resume_clock`` reads it, the fake client advances it."""

    def __init__(self, start=100.0):
        self.now = start

    def __call__(self):
        return self.now

    def advance(self, seconds):
        self.now += seconds


def _run(client, session_id='sid-1'):
    server = GatewayACPAgent.__new__(GatewayACPAgent)
    return asyncio.run(GatewayACPAgent._resume_rpc(server, client, session_id))


def test_slow_resume_logs_warning(monkeypatch, caplog):
    clock = _Clock()
    monkeypatch.setattr(gateway_server, '_resume_clock', clock)
    client = _FakeClient(delay=6.0, clock=clock)
    with caplog.at_level(logging.WARNING):
        result = _run(client)
    assert result == {"ok": True}
    assert client.calls == [("session.resume", {"session_id": "sid-1"})]
    warned = [r for r in caplog.records if "slow session.resume" in r.getMessage()]
    assert len(warned) == 1
    assert "sid-1" in warned[0].getMessage()
    # The elapsed time is measured, not implied: 6s of clock, reported in ms.
    assert "elapsed_ms=6000" in warned[0].getMessage()


def test_fast_resume_logs_nothing(monkeypatch, caplog):
    clock = _Clock()
    monkeypatch.setattr(gateway_server, '_resume_clock', clock)
    with caplog.at_level(logging.WARNING):
        _run(_FakeClient(delay=0.1, clock=clock))
    assert not [r for r in caplog.records if "slow session.resume" in r.getMessage()]


def test_resume_error_still_propagates(monkeypatch, caplog):
    clock = _Clock()

    class _Boom(_FakeClient):
        async def rpc(self, method, **params):
            clock.advance(7.0)
            raise RuntimeError("gateway went away")

    monkeypatch.setattr(gateway_server, '_resume_clock', clock)
    with caplog.at_level(logging.WARNING):
        with pytest.raises(RuntimeError):
            _run(_Boom())
    assert any("slow session.resume" in r.getMessage() for r in caplog.records)


def test_one_warning_per_session_per_window(monkeypatch, caplog):
    clock = _Clock()
    monkeypatch.setattr(gateway_server, '_resume_clock', clock)
    server = GatewayACPAgent.__new__(GatewayACPAgent)
    client = _FakeClient(delay=6.0, clock=clock)

    with caplog.at_level(logging.WARNING):
        # One open adopts, resumes and retries the same session inside the window.
        for _ in range(3):
            asyncio.run(GatewayACPAgent._resume_rpc(server, client, 'sid-1'))
        same = [r for r in caplog.records if "slow session.resume" in r.getMessage()]

        # A different session is its own cold start.
        asyncio.run(GatewayACPAgent._resume_rpc(server, client, 'sid-2'))
        both = [r for r in caplog.records if "slow session.resume" in r.getMessage()]

    assert len(same) == 1
    assert len(both) == 2
