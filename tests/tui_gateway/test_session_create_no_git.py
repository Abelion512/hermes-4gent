"""`session.create` answers without a git subprocess, runs as a long handler, and caches the branch.

On a proot/Android mount one git spawn costs seconds: the create response used to run
`git_probe.branch` inline (two spawns) on the reader, which starved approval.respond and
session.interrupt and pushed the whole response past the client's 30 s deadline. The response is
already `lazy: True` and the gateway pushes `session.info` (branch included) once the agent is
built, so create may answer with a cached name or null.
"""

from __future__ import annotations

import os

import pytest

from tui_gateway import git_probe, server


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setattr(server, "_schedule_agent_build", lambda _sid: None)
    monkeypatch.setattr(server, "_schedule_session_cap_enforcement", lambda: None)
    git_probe._branch_cache.invalidate()
    yield tmp_path
    git_probe._branch_cache.invalidate()


def test_create_answers_without_spawning_git_or_scanning_projects(home, monkeypatch):
    def boom(*_args, **_kwargs):
        raise AssertionError("session.create must not run a git probe")

    def no_project_scan(_cwd):
        raise AssertionError("session.create must not resolve the project row")

    monkeypatch.setattr(git_probe, "run_git", boom)
    monkeypatch.setattr(server, "_project_info_for_cwd", no_project_scan)

    created = server._methods["session.create"]("rid-create", {"cols": 80})
    sid = created["result"]["session_id"]
    try:
        info = created["result"]["info"]
        assert info["branch"] is None, "a cold cache answers null, not a probed branch"
        assert info["project"] is None, "the project row is filled by the session.info push"
        assert info["lazy"] is True
    finally:
        server._sessions.pop(sid, None)


def test_create_answers_with_the_cached_branch_once_warm(home, monkeypatch):
    cwd = str(home / "repo")
    os.makedirs(os.path.join(cwd, ".git"))
    with open(os.path.join(cwd, ".git", "HEAD"), "w", encoding="utf-8") as fh:
        fh.write("ref: refs/heads/work\n")
    monkeypatch.setattr(git_probe, "run_git", lambda *_a, **_k: "work")
    assert git_probe.branch(cwd) == "work"  # warms the cache

    created = server._methods["session.create"]("rid-create", {"cols": 80, "cwd": cwd})
    sid = created["result"]["session_id"]
    try:
        assert created["result"]["info"]["branch"] == "work"
    finally:
        server._sessions.pop(sid, None)


def test_create_and_branch_stored_are_long_handlers():
    assert "session.create" in server._LONG_HANDLERS
    assert "session.branch_stored" in server._LONG_HANDLERS


def test_branch_cache_invalidates_when_head_moves(tmp_path, monkeypatch):
    cwd = str(tmp_path / "repo")
    os.makedirs(os.path.join(cwd, ".git"))
    head = os.path.join(cwd, ".git", "HEAD")
    with open(head, "w", encoding="utf-8") as fh:
        fh.write("ref: refs/heads/main\n")

    calls: list[str] = []

    def fake_run_git(_cwd, *args):
        calls.append(args[0])
        return "main"

    monkeypatch.setattr(git_probe, "run_git", fake_run_git)
    assert git_probe.branch(cwd) == "main"
    assert git_probe.branch(cwd) == "main"
    assert len(calls) == 1, "a second read comes from the cache"

    # A checkout rewrites HEAD: new mtime/size, so the cached name no longer matches the stamp.
    with open(head, "w", encoding="utf-8") as fh:
        fh.write("ref: refs/heads/feature/other-branch\n")
    monkeypatch.setattr(git_probe, "run_git", lambda _cwd, *a: calls.append(a[0]) or "feature/other-branch")
    assert git_probe.branch(cwd) == "feature/other-branch"
    assert len(calls) == 2, "a moved HEAD re-probes"


def test_cached_branch_never_probes(tmp_path):
    cwd = str(tmp_path / "repo")
    os.makedirs(os.path.join(cwd, ".git"))
    with open(os.path.join(cwd, ".git", "HEAD"), "w", encoding="utf-8") as fh:
        fh.write("ref: refs/heads/main\n")
    assert git_probe.cached_branch(cwd) is None


def test_stage_timings_are_silent_unless_the_debug_env_is_set(home, caplog, monkeypatch):
    monkeypatch.delenv("HERMES_DEBUG_SESSION_CREATE_TIMING", raising=False)
    created = server._methods["session.create"]("rid-create", {"cols": 80})
    server._sessions.pop(created["result"]["session_id"], None)
    assert "timing:" not in caplog.text


def test_stage_timings_log_every_stage_when_enabled(home, caplog, monkeypatch):
    monkeypatch.setenv("HERMES_DEBUG_SESSION_CREATE_TIMING", "1")
    with caplog.at_level("INFO"):
        created = server._methods["session.create"]("rid-create", {"cols": 80})
    server._sessions.pop(created["result"]["session_id"], None)
    line = next((r.getMessage() for r in caplog.records if "timing:" in r.getMessage()), None)
    assert line is not None, "the timer must log one line per create when the env is set"
    for stage in ("profile_home=", "overrides=", "register=", "persist=", "schedule_build=", "messages=", "total="):
        assert stage in line, f"{stage} missing from {line}"
