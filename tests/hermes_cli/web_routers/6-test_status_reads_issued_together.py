"""``/api/status``'s four independent reads are issued together, not one after another.

``get_status`` awaited ``_status_local_reads``, ``_resolve_gateway_status``,
``_collect_profile_gateway_topology_cached`` and ``_status_active_sessions`` in sequence. None of
them consumes another's result, and each is a disk, process or health probe: on a slow host the
probe took 0.7-1.3 s idle and 7.8 s while one other request held the disk. They are now gathered,
so the probe costs the slowest read instead of their sum — the payload is unchanged.
"""

from __future__ import annotations

import asyncio
import threading

import pytest
from starlette.concurrency import run_in_threadpool

from hermes_cli.web_routers import status as status_mod

_LOCAL = {"version": "0.0.0-test", "config_version": 1, "latest_config_version": 1,
          "can_update_hermes": True, "nous_session_valid": False}
_TOPOLOGY = {"profiles": [], "parked_profiles": [], "gateway_mode": "single", "gateways": []}


def _barrier_reads(monkeypatch, parties: int):
    """Three of the four reads park on a shared barrier: they only finish if they overlap."""
    barrier = threading.Barrier(parties, timeout=5)
    entered: list[str] = []

    def _read(name, value):
        def _run():
            entered.append(name)
            barrier.wait()
            return value
        return _run

    monkeypatch.setattr(status_mod, "_status_local_reads", _read("local", _LOCAL))
    monkeypatch.setattr(status_mod, "_collect_profile_gateway_topology_cached",
                        _read("topology", _TOPOLOGY))

    async def _sessions():
        return await run_in_threadpool(_read("sessions", 2))

    monkeypatch.setattr(status_mod, "_status_active_sessions", _sessions)
    return entered


def test_status_issues_its_independent_reads_together(monkeypatch):
    entered = _barrier_reads(monkeypatch, parties=3)

    result = asyncio.run(status_mod.get_status(None, None))

    assert set(entered) == {"local", "topology", "sessions"}, (
        "a /api/status read never ran — the reads are still sequential")
    # Payload unchanged: every read's value landed where it did before.
    assert result["version"] == "0.0.0-test"
    assert result["active_sessions"] == 2
    assert result["gateway_mode"] == "single"
    assert result["overall"] in ("ok", "degraded")


def test_two_concurrent_status_polls_do_not_hold_each_other(monkeypatch):
    """A second poll while the first is still probing must reach its own reads."""
    barrier = threading.Barrier(2, timeout=5)

    def _local():
        barrier.wait()
        return dict(_LOCAL)

    monkeypatch.setattr(status_mod, "_status_local_reads", _local)

    async def _drive():
        return await asyncio.gather(
            status_mod.get_status(None, None),
            status_mod.get_status(None, None),
        )

    first, second = asyncio.run(_drive())

    assert first["version"] == second["version"] == "0.0.0-test"
    assert first["active_sessions"] == second["active_sessions"]


def test_the_slowest_read_sets_the_probe_cost(monkeypatch):
    """Three slow reads cost ~one read's latency, not their sum."""
    import time

    delay = 0.4

    def _slow(value):
        def _run():
            time.sleep(delay)  # health: allow HX013 -- the slow read is the behaviour under test
            return value
        return _run

    monkeypatch.setattr(status_mod, "_status_local_reads", _slow(_LOCAL))
    monkeypatch.setattr(status_mod, "_collect_profile_gateway_topology_cached", _slow(_TOPOLOGY))

    async def _sessions():
        return await run_in_threadpool(_slow(1))

    monkeypatch.setattr(status_mod, "_status_active_sessions", _sessions)

    started = time.monotonic()
    asyncio.run(status_mod.get_status(None, None))
    elapsed = time.monotonic() - started

    assert elapsed < delay * 2.5, f"/api/status serialized its reads ({elapsed:.2f}s for 3 x {delay}s)"
