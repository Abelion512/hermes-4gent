"""``/api/env`` must not queue behind the process-wide profile lock.

The Keys page polls ``/api/env``. ``_get_env_vars_sync`` wrapped its ``.env`` read in
``_profile_scope``, which takes ``_SKILLS_PROFILE_LOCK`` for the whole block — and a
``session.create`` holds that lock for its entire span. Measured on a slow host: 806 ms idle,
5.6 s while one session was being created, for a route that only reads a file.

The current profile's ``.env`` needs no lock: no ``HERMES_HOME`` override is published for it and
the read mutates nothing, so it now reads a snapshot keyed on the file's own ``(mtime_ns, size)``.
A ``?profile=`` naming ANOTHER profile still takes the scope, because that scope is what points
``load_env()`` at the other home.
"""

from __future__ import annotations

import contextlib
import threading

import pytest
from fastapi import HTTPException

from hermes_cli import web_server_profiles
from hermes_cli.web_routers import config_env

_LOCK_HOLD_SECONDS = 30


@pytest.fixture
def hermes_home(monkeypatch, tmp_path):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    (tmp_path / ".env").write_text("OPENAI_API_KEY=sk-test\n", encoding="utf-8")
    config_env._env_snapshots.clear()
    yield tmp_path
    config_env._env_snapshots.clear()


def _hold_skills_profile_lock():
    """Take the process-wide profile lock the way a long scoped request (session.create) does."""
    lock = web_server_profiles._SKILLS_PROFILE_LOCK
    held, release = threading.Event(), threading.Event()

    def _hold():
        with lock:
            held.set()
            release.wait(_LOCK_HOLD_SECONDS)

    holder = threading.Thread(target=_hold, daemon=True)
    holder.start()
    assert held.wait(5), "could not take the profile lock for the test"
    return release, holder


def _run_with_deadline(fn, deadline=5.0):
    """Run *fn* on its own thread; return (finished, result)."""
    finished = threading.Event()
    box = {}

    def _run():
        try:
            box["value"] = fn()
        finally:
            finished.set()

    thread = threading.Thread(target=_run, daemon=True)
    thread.start()
    return finished.wait(deadline), box


def test_current_profile_env_read_does_not_wait_for_the_profile_lock(hermes_home):
    release, holder = _hold_skills_profile_lock()
    try:
        finished, box = _run_with_deadline(lambda: config_env._get_env_vars_sync(None))
    finally:
        release.set()
        holder.join(5)

    assert finished, "/api/env waited on the process-wide profile lock a session.create holds"
    rows = box["value"]
    assert rows["OPENAI_API_KEY"]["is_set"] is True


def test_another_profiles_env_read_still_takes_the_profile_scope(hermes_home, monkeypatch):
    """The lock is load-bearing for a ?profile= that names a DIFFERENT home — keep it there."""
    entered: list[str] = []
    real_scope = web_server_profiles._profile_scope

    @contextlib.contextmanager
    def _spy(profile):
        entered.append(profile)
        with real_scope(profile):
            yield

    monkeypatch.setattr(web_server_profiles, "_profile_scope", _spy)

    config_env._get_env_vars_sync(None)
    assert entered == [], "the current profile took the scoped (locked) path"

    other = hermes_home / "profiles" / "b"
    other.mkdir(parents=True)
    (other / ".env").write_text("ANTHROPIC_API_KEY=sk-ant-other\n", encoding="utf-8")
    rows = config_env._get_env_vars_sync("b")
    assert entered == ["b"]
    assert rows["ANTHROPIC_API_KEY"]["is_set"] is True
    assert rows["OPENAI_API_KEY"]["is_set"] is False, "another profile's home was not the one read"


def test_unknown_profile_still_404s(hermes_home):
    with pytest.raises(HTTPException) as excinfo:
        config_env._get_env_vars_sync("does-not-exist")
    assert excinfo.value.status_code == 404


def test_env_snapshot_follows_the_file(hermes_home):
    first = config_env._get_env_vars_sync(None)
    assert first["OPENAI_API_KEY"]["is_set"] is True

    (hermes_home / ".env").write_text("ANTHROPIC_API_KEY=sk-ant-written\n", encoding="utf-8")
    second = config_env._get_env_vars_sync(None)
    assert second["ANTHROPIC_API_KEY"]["is_set"] is True
    assert second["OPENAI_API_KEY"]["is_set"] is False
