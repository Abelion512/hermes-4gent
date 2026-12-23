"""A tool its own probe dropped leaves a trace the model and the user can read.

Absence stays out of the schema list (a listed tool that cannot run wastes a planning step), but the
reason is recorded, shown in the availability data, and returned to a call that asks for the tool.
"""

import json
import threading

import pytest

from tools import registry as registry_mod
from tools.registry import registry

_TOOL = "zz_absent_probe"


@pytest.fixture
def absent_tool():
    def probe_fails() -> bool:
        return False

    registry.register(_TOOL, "zz_absent_toolset", {"name": _TOOL, "description": "probe", "parameters": {
        "type": "object", "properties": {}}},
        handler=lambda args, **_: json.dumps({"ok": True}),
        check_fn=probe_fails, requires_env=["ZZ_ABSENT_PROBE_KEY"])
    yield
    registry.deregister(_TOOL)


def test_dropped_tool_is_absent_from_the_schema_list(absent_tool):
    assert registry.get_definitions({_TOOL}) == []


def test_dropped_tool_is_recorded_with_a_readable_reason(absent_tool):
    registry.get_definitions({_TOOL})

    notes = {note["tool"]: note for note in registry.absent_tool_notes()}
    assert _TOOL in notes
    assert notes[_TOOL]["toolset"] == "zz_absent_toolset"
    assert notes[_TOOL]["reason"] == "needs ZZ_ABSENT_PROBE_KEY"
    assert registry.absence_reason(_TOOL) == "needs ZZ_ABSENT_PROBE_KEY"


def test_an_unregistered_name_never_borrows_an_absence_reason(absent_tool):
    """The reason belongs to a tool this process dropped, not to every unknown name."""
    registry.get_definitions({_TOOL})

    assert registry.absence_reason("zz_never_registered") is None
    assert "Unknown tool" in json.loads(registry.dispatch("zz_never_registered", {}))["error"]


def test_availability_data_carries_the_reason(absent_tool):
    _available, unavailable = registry.check_tool_availability(quiet=True)

    entry = next(item for item in unavailable if item["name"] == "zz_absent_toolset")
    assert entry["reason"] == "needs ZZ_ABSENT_PROBE_KEY"


class _TrackingLock:
    """An RLock that counts how many times the registry took it."""

    def __init__(self) -> None:
        self._lock = threading.RLock()
        self.acquired = 0

    def __enter__(self):
        self._lock.acquire()
        self.acquired += 1
        return self

    def __exit__(self, *exc_info):
        self._lock.release()
        return False


def test_absence_state_is_written_and_read_under_the_registry_lock(absent_tool, monkeypatch):
    """The registry's other state is lock-guarded; absence must be too.

    Schemas are built from more than one thread, so an unguarded write can land while another
    thread is walking the mapping in ``absent_tool_notes`` and raise "dictionary changed size
    during iteration" inside a tool call.
    """
    tracker = _TrackingLock()
    monkeypatch.setattr(registry, "_lock", tracker)

    registry.get_definitions({_TOOL})
    assert tracker.acquired >= 1, "the write side took no lock"

    before = tracker.acquired
    registry.absent_tool_notes()
    assert tracker.acquired == before + 1, "absent_tool_notes walked the mapping without the lock"

    before = tracker.acquired
    registry.absence_reason(_TOOL)
    assert tracker.acquired == before + 1, "absence_reason read the mapping without the lock"


def test_concurrent_schema_builds_and_absence_reads_do_not_race(absent_tool):
    """A reader walking the mapping while another thread writes it must not raise."""
    errors: list[BaseException] = []
    stop = threading.Event()

    def writer() -> None:
        try:
            for _ in range(200):
                registry.get_definitions({_TOOL})
        except BaseException as exc:  # the point is to catch a racing failure
            errors.append(exc)
        finally:
            stop.set()

    def reader() -> None:
        try:
            while not stop.is_set():
                registry.absent_tool_notes()
                registry.absence_reason(_TOOL)
        except BaseException as exc:  # a racing failure is the thing this test exists to catch
            errors.append(exc)

    threads = [threading.Thread(target=writer), threading.Thread(target=reader)]
    for thread in threads:
        thread.start()
    for thread in threads:
        thread.join(timeout=30)

    assert not errors, errors
