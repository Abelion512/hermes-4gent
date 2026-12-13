"""Gateway-side logging for a slow session.resume."""

import asyncio
import logging

import pytest

from acp_adapter import gateway_server


class _FakeClient:
    def __init__(self, delay=0.0):
        self.delay = delay
        self.calls = []

    async def rpc(self, method, **params):
        self.calls.append((method, params))
        if self.delay:
            await asyncio.sleep(self.delay)
        return {"ok": True}


def _server_class():
    for obj in vars(gateway_server).values():
        if isinstance(obj, type) and hasattr(obj, "_resume_rpc"):
            return obj
    raise AssertionError("no class defines _resume_rpc")


def _run(client):
    cls = _server_class()
    server = cls.__new__(cls)
    return asyncio.run(cls._resume_rpc(server, client, "sid-1"))


def test_slow_resume_logs_warning(monkeypatch, caplog):
    monkeypatch.setattr(gateway_server, "SLOW_SESSION_RESUME_MS", 0)
    client = _FakeClient()
    with caplog.at_level(logging.WARNING):
        result = _run(client)
    assert result == {"ok": True}
    assert client.calls == [("session.resume", {"session_id": "sid-1"})]
    assert any(
        "slow session.resume" in r.getMessage() and "sid-1" in r.getMessage()
        for r in caplog.records
    )


def test_fast_resume_logs_nothing(monkeypatch, caplog):
    monkeypatch.setattr(gateway_server, "SLOW_SESSION_RESUME_MS", 60_000)
    with caplog.at_level(logging.WARNING):
        _run(_FakeClient())
    assert not [r for r in caplog.records if "slow session.resume" in r.getMessage()]


def test_resume_error_still_propagates(monkeypatch, caplog):
    class _Boom(_FakeClient):
        async def rpc(self, method, **params):
            raise RuntimeError("gateway went away")

    monkeypatch.setattr(gateway_server, "SLOW_SESSION_RESUME_MS", 0)
    with caplog.at_level(logging.WARNING):
        with pytest.raises(RuntimeError):
            _run(_Boom())
    assert any("slow session.resume" in r.getMessage() for r in caplog.records)
