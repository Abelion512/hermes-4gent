"""``hermes gateway resume-if-pending``: bring the gateway back after a restart that never landed.

The gap this closes: `hermes update` stops the gateway service on purpose, swaps the
code, and then starts it again. When that start step fails, nothing else tries:
systemd does not restart a unit that was stopped (``Restart=`` applies to failures, not
to an operator stop), so the gateway stays down until a person notices. Reported
upstream as the "gateway never came back after an update" outage.

A companion timer (``hermes-gateway-resume.timer``, ``OnUnitInactiveSec=60s``) runs this
verb. It starts the unit only when a planned restart is genuinely pending, so it never
fights an explicit ``systemctl --user stop``:

1. the unit is not active and no gateway process is running for this home;
2. ``<HERMES_HOME>/.restart_pending.json`` exists and is younger than
   :data:`MARKER_TTL_SECONDS`;
3. that marker is newer than the planned-stop marker;
4. :mod:`gateway.restart_loop_guard` has not tripped on a restart loop.

Every refusal is a silent success (exit 0): the timer fires again in a minute, and a
"nothing to do" line in the journal every minute is noise, not information. The one
case worth a line is a start that was attempted.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional

# A planned restart older than this is not "the update is still finishing", it is a
# restart that failed and was given up on. Long enough to cover a slow dependency
# install on a small machine, short enough that a stale marker cannot resurrect a
# gateway the user stopped a day ago.
MARKER_TTL_SECONDS = 1800.0

RESTART_MARKER_FILENAME = ".restart_pending.json"


@dataclass(frozen=True)
class ResumeDecision:
    """What the verb decided, and why. ``reason`` is for the journal, not for the user."""

    start: bool
    reason: str


def _home() -> Path:
    from hermes_constants import get_process_hermes_home

    return get_process_hermes_home()


def _read_json(path: Path) -> Optional[dict]:
    try:
        data = json.loads(path.read_text(encoding="utf-8-sig"))
    except (OSError, ValueError):
        return None
    return data if isinstance(data, dict) else None


def _requested_at(payload: Optional[dict]) -> Optional[float]:
    if not payload:
        return None
    value = payload.get("requested_at")
    return float(value) if isinstance(value, (int, float)) else None


def restart_marker_path(home: Optional[Path] = None) -> Path:
    """The marker ``gateway/restart_notice.py`` writes for a planned restart."""
    try:
        from gateway.restart_notice import planned_restart_marker_path

        return planned_restart_marker_path(home)
    except Exception:
        return (home or _home()) / RESTART_MARKER_FILENAME


def stop_marker_path(home: Optional[Path] = None) -> Path:
    """The marker a planned stop writes, when this release has one."""
    try:
        from gateway import status

        for name in ("planned_stop_marker_path", "_planned_stop_marker_path"):
            getter = getattr(status, name, None)
            if callable(getter):
                return getter(home)
    except Exception:
        pass
    return (home or _home()) / ".stop_pending.json"


def _unit_is_active() -> bool:
    """``systemctl --user is-active`` for the gateway unit; False when systemd cannot answer."""
    try:
        proc = subprocess.run(
            ["systemctl", "--user", "is-active", "hermes-gateway.service"],
            capture_output=True, text=True, timeout=10, check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return False
    return proc.stdout.strip() == "active"


def _gateway_pid() -> Optional[int]:
    try:
        from hermes_cli.gateway import find_gateway_pids

        pids = find_gateway_pids()
    except Exception:
        return None
    return pids[0] if pids else None


def _loop_guard_tripped() -> bool:
    """True when the restart-loop breaker already has a full chain of restart-interrupted boots."""
    try:
        from gateway import restart_loop_guard as guard

        boots = guard._load_boots()  # the breaker's own state, read-only
        return len(boots) >= guard.DEFAULT_MAX_RESTARTS
    except Exception:
        # A guard that cannot be read must not block recovery: failing open here means at
        # worst one extra start, which the guard's next boot record bounds anyway.
        return False


def decide(home: Optional[Path] = None, now: Optional[float] = None) -> ResumeDecision:
    """Decide whether to start the unit. Pure apart from the two read-only probes."""
    home = home or _home()
    now = time.time() if now is None else now

    if _unit_is_active():
        return ResumeDecision(False, "unit already active")
    if _gateway_pid() is not None:
        return ResumeDecision(False, "a gateway process is already running outside the unit")

    restart_at = _requested_at(_read_json(restart_marker_path(home)))
    if restart_at is None:
        return ResumeDecision(False, "no planned restart: this is an explicit stop, leave it stopped")

    age = now - restart_at
    if age > MARKER_TTL_SECONDS:
        return ResumeDecision(False, f"planned restart is stale ({age:.0f}s > {MARKER_TTL_SECONDS:.0f}s)")
    if age < 0:
        return ResumeDecision(False, "planned restart marker is in the future; clock skew, not acting")

    stop_at = _requested_at(_read_json(stop_marker_path(home)))
    if stop_at is not None and stop_at > restart_at:
        return ResumeDecision(False, "a planned stop is newer than the planned restart")

    if _loop_guard_tripped():
        return ResumeDecision(False, "restart loop breaker tripped; refusing to add another boot")

    return ResumeDecision(True, f"planned restart {age:.0f}s old and the unit is down")


def start_unit() -> tuple[bool, str]:
    """Start the installed service. Returns ``(started, detail)``."""
    try:
        proc = subprocess.run(
            ["systemctl", "--user", "start", "hermes-gateway.service"],
            capture_output=True, text=True, timeout=120, check=False,
        )
    except (OSError, subprocess.SubprocessError) as exc:
        return False, f"could not run systemctl: {exc}"
    detail = (proc.stderr or proc.stdout or "").strip()
    return proc.returncode == 0, detail


def run_resume(*, dry_run: bool = False, quiet: bool = False) -> int:
    """Entry point for ``hermes gateway resume-if-pending``."""
    decision = decide()
    if not decision.start:
        if not quiet:
            print(f"resume-if-pending: nothing to do ({decision.reason})")
        return 0
    if dry_run:
        print(f"resume-if-pending: would start the gateway ({decision.reason})")
        return 0
    started, detail = start_unit()
    if started:
        print(f"resume-if-pending: started the gateway ({decision.reason})")
        return 0
    print(f"resume-if-pending: start failed ({detail or 'systemctl returned non-zero'})", file=sys.stderr)
    return 1


def cmd_from_args(args) -> int:
    """``argparse`` handler for the registered ``resume-if-pending`` subcommand."""
    return run_resume(dry_run=getattr(args, "dry_run", False), quiet=getattr(args, "quiet", False))


def add_resume_parser(subparsers) -> argparse.ArgumentParser:
    """Register ``hermes gateway resume-if-pending``."""
    parser = subparsers.add_parser(
        "resume-if-pending",
        help="Start the gateway when a planned restart is still pending (used by the resume timer)",
    )
    parser.add_argument("--dry-run", dest="dry_run", action="store_true",
                        help="Report the decision without starting anything")
    parser.add_argument("--quiet", dest="quiet", action="store_true",
                        help="Print nothing when there is nothing to do")
    return parser
