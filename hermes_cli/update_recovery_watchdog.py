"""A recovery that outlives the updater: the gateway comes back if the update dies.

The pause is deliberate (#393): the updater drains the gateway and then stops its unit through
systemd, because a drained gateway exits 75 asking for a restart that systemd would honour within
``RestartSec`` - still on the old tree, while the checkout is moving. A deliberate stop is not a
failure exit, so no restart policy applies to it either.

What nothing covered is the case this module is for: the update process itself dying after that
stop. The restart phase lives inside the updater (``update_cmd_fleet._restart_systemd_gateway_units``)
and so do both recovery modules, and the durable pause record is only consumed by a *later launch* -
but on a host whose only launch was the gateway just stopped, no later launch happens. The host then
stays down until a human opens a terminal, and the webapp's terminal runs through that same gateway.

So the recovery is armed outside both the updater and the gateway: a transient systemd user timer
that runs a plain ``hermes gateway start`` after a delay longer than the drain-plus-stop window.
That start is an ordinary launch, so the pause record's own rules decide what it does (it is
fail-closed on a torn tree). A restart phase that succeeds disarms the timer, so the normal path
leaves nothing behind.

Arming is best effort: a host without a user systemd session, or a timer that cannot be created,
must not turn a working pause into a refused one. The update's own restart phase still runs.
"""

from __future__ import annotations

import shutil
import subprocess
import sys

#: How long the updater gets to finish before the watchdog starts the gateway again. The drain
#: budget plus the stop window is minutes at most; an update that is still applying files past this
#: is the case the watchdog exists for, and a ``hermes gateway start`` on a mid-move tree is refused
#: by the pause record rather than booting the old code.
DEFAULT_DELAY_S = 900

_UNIT_PREFIX = "hermes-update-recovery"


def timer_name(unit: str) -> str:
    """The transient timer unit for *unit*, deterministic so a restart can disarm it by name.

    The stop path names the unit ``hermes-gateway.service`` while the restart phase parses
    ``hermes-gateway`` out of ``systemctl list-units``; the suffix is dropped so both sides agree.
    """
    bare = str(unit)
    for suffix in (".service", ".timer"):
        bare = bare.removesuffix(suffix)
    safe = "".join(ch if ch.isalnum() or ch in "-_.@" else "-" for ch in bare)
    return f"{_UNIT_PREFIX}-{safe}"


def _launcher() -> list[str]:
    """The command that starts a gateway: the real ``hermes`` entry point when one is on PATH.

    No environment override: a recovery path a variable can repoint is a way to make the watchdog
    run something else, and this repo keeps behavioural settings out of HERMES_* variables.
    """
    found = shutil.which("hermes")
    if found:
        return [found]
    # No __main__ module: the console script is hermes_cli.main:main, so call that directly. The
    # arguments after -c become sys.argv[1:], which is what the CLI parses.
    return [sys.executable, "-c", "import sys; from hermes_cli.main import main; sys.exit(main())"]


def _run(cmd: list[str], timeout: float = 15.0) -> subprocess.CompletedProcess | None:
    try:
        return subprocess.run(cmd, capture_output=True, text=True, encoding="utf-8", errors="replace",
                             timeout=timeout, check=False)
    except (OSError, subprocess.SubprocessError):
        return None


def arm(unit: dict, *, delay_s: int = DEFAULT_DELAY_S, launcher: list[str] | None = None,
        run=_run) -> str | None:
    """Arm the watchdog for *unit* before it is stopped. Returns the timer unit, or None.

    Only a systemd unit can be brought back by systemd; a launchd job or a bare gateway is left to
    the paths that already handle them.
    """
    if unit.get("kind") != "systemd":
        return None
    name = timer_name(unit.get("unit") or "")
    command = [
        "systemd-run", "--user", "--collect",
        f"--unit={name}",
        f"--on-active={int(delay_s)}s",
        f"--description=Hermes gateway recovery for {unit.get('unit')}",
        *(launcher or _launcher()),
        "gateway", "start",
    ]
    try:
        result = run(command)
    except (OSError, subprocess.SubprocessError):
        return None
    if result is None or getattr(result, "returncode", 1) != 0:
        return None
    return name


def disarm(name: str | None, *, run=_run) -> None:
    """Cancel an armed watchdog. Called once the restart phase has brought the unit back."""
    if not name:
        return
    run(["systemctl", "--user", "stop", f"{name}.timer"])
    run(["systemctl", "--user", "reset-failed", f"{name}.timer"])
