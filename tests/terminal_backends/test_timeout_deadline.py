"""A foreground command's timeout must land at the timeout, not after its teardown.

The timeout branch used to wait for the whole process-group teardown (TERM grace, then a KILL
wait, on top of a tree snapshot that scales with the host's process count), and the
``run_bounded_sync`` backstop then started a SECOND teardown on the tool thread. A 3 s timeout
returned at 8 s on an idle machine; on a loaded phone a 120 s timeout returned at 162.9 s.
"""
import subprocess
import time

import pytest

from terminal_backends.local import LocalEnvironment

TOLERANCE_S = 5.0


@pytest.fixture
def local_env():
    env = LocalEnvironment(cwd="/tmp")
    try:
        yield env
    finally:
        env.cleanup()


def _run(env, command, timeout):
    started = time.monotonic()
    result = env.execute(command, timeout=timeout, bounded_capture=True)
    return result, time.monotonic() - started


@pytest.mark.platforms("linux")
def test_timeout_returns_within_a_small_tolerance(local_env):
    result, elapsed = _run(local_env, "sleep 8", 2)
    assert result["returncode"] == 124
    assert "[Command timed out after 2s]" in result["output"]
    assert elapsed < 2 + TOLERANCE_S, f"2 s timeout returned at {elapsed:.1f}s"


@pytest.mark.platforms("linux")
def test_timed_out_command_is_still_killed(local_env):
    """The result returns before the teardown; the command must not survive it."""
    marker = f"hermes-timeout-probe-{time.time_ns()}"
    result, _ = _run(local_env, f"exec -a {marker} sleep 30", 1)
    assert result["returncode"] == 124
    deadline = time.monotonic() + TOLERANCE_S
    while time.monotonic() < deadline:
        alive = subprocess.run(["pgrep", "-f", marker], check=False, capture_output=True, text=True)
        if not alive.stdout.strip():
            return
        time.sleep(0.2)
    pytest.fail(f"timed-out command {marker} was still running {TOLERANCE_S}s after the result")


@pytest.mark.platforms("linux")
def test_backstop_does_not_start_a_second_teardown(local_env):
    class Spawned:
        _hermes_teardown_started = True

    called = []
    local_env._kill_process = lambda proc: called.append(proc)
    local_env._kill_spawned_tree(Spawned())
    assert called == []
