"""Tests for ``hermes gateway resume-if-pending``.

The decision is pure apart from two read-only probes, so every case here drives
``decide()`` with the probes patched and a marker pair written to a tmp_path. No
systemd and no real gateway are involved.
"""

from __future__ import annotations

import json
import time
from pathlib import Path

import pytest

from hermes_cli import gateway_resume as resume


@pytest.fixture()
def home(tmp_path: Path) -> Path:
    return tmp_path


def write_marker(path: Path, requested_at: float) -> None:
    path.write_text(json.dumps({"requested_at": requested_at, "via_service": True}), encoding="utf-8")


@pytest.fixture(autouse=True)
def probes(monkeypatch):
    """Default: unit down, no stray gateway process, no loop."""
    monkeypatch.setattr(resume, "_unit_is_active", lambda: False)
    monkeypatch.setattr(resume, "_gateway_pid", lambda: None)
    monkeypatch.setattr(resume, "_loop_guard_tripped", lambda: False)


def test_no_marker_is_an_explicit_stop(home: Path) -> None:
    decision = resume.decide(home=home, now=time.time())
    assert decision.start is False
    assert "explicit stop" in decision.reason


def test_fresh_planned_restart_starts(home: Path) -> None:
    now = time.time()
    write_marker(resume.restart_marker_path(home), now - 30)
    decision = resume.decide(home=home, now=now)
    assert decision.start is True


def test_stale_planned_restart_does_not_start(home: Path) -> None:
    now = time.time()
    write_marker(resume.restart_marker_path(home), now - resume.MARKER_TTL_SECONDS - 1)
    decision = resume.decide(home=home, now=now)
    assert decision.start is False
    assert "stale" in decision.reason


def test_future_marker_is_clock_skew(home: Path) -> None:
    now = time.time()
    write_marker(resume.restart_marker_path(home), now + 600)
    decision = resume.decide(home=home, now=now)
    assert decision.start is False
    assert "future" in decision.reason


def test_newer_planned_stop_wins(home: Path) -> None:
    now = time.time()
    write_marker(resume.restart_marker_path(home), now - 120)
    write_marker(resume.stop_marker_path(home), now - 60)
    decision = resume.decide(home=home, now=now)
    assert decision.start is False
    assert "planned stop is newer" in decision.reason


def test_loop_guard_tripped_blocks_start(home: Path, monkeypatch) -> None:
    now = time.time()
    write_marker(resume.restart_marker_path(home), now - 30)
    monkeypatch.setattr(resume, "_loop_guard_tripped", lambda: True)
    decision = resume.decide(home=home, now=now)
    assert decision.start is False
    assert "loop breaker" in decision.reason


def test_active_unit_is_left_alone(home: Path, monkeypatch) -> None:
    now = time.time()
    write_marker(resume.restart_marker_path(home), now - 30)
    monkeypatch.setattr(resume, "_unit_is_active", lambda: True)
    decision = resume.decide(home=home, now=now)
    assert decision.start is False
    assert "already active" in decision.reason


def test_running_gateway_outside_unit_blocks_a_second_instance(home: Path, monkeypatch) -> None:
    now = time.time()
    write_marker(resume.restart_marker_path(home), now - 30)
    monkeypatch.setattr(resume, "_gateway_pid", lambda: 4242)
    decision = resume.decide(home=home, now=now)
    assert decision.start is False
    assert "already running" in decision.reason


def test_dry_run_never_starts(home: Path, monkeypatch, capsys) -> None:
    now = time.time()
    write_marker(resume.restart_marker_path(home), now - 30)
    monkeypatch.setattr(resume, "_home", lambda: home)
    called = []
    monkeypatch.setattr(resume, "start_unit", lambda: called.append(True) or (True, ""))
    assert resume.run_resume(dry_run=True) == 0
    assert called == []
    assert "would start" in capsys.readouterr().out


def test_start_failure_is_reported(home: Path, monkeypatch, capsys) -> None:
    now = time.time()
    write_marker(resume.restart_marker_path(home), now - 30)
    monkeypatch.setattr(resume, "_home", lambda: home)
    monkeypatch.setattr(resume, "start_unit", lambda: (False, "Unit not found"))
    assert resume.run_resume() == 1
    assert "start failed" in capsys.readouterr().err


def test_quiet_prints_nothing_when_idle(home: Path, monkeypatch, capsys) -> None:
    monkeypatch.setattr(resume, "_home", lambda: home)
    assert resume.run_resume(quiet=True) == 0
    captured = capsys.readouterr()
    assert captured.out == "" and captured.err == ""
