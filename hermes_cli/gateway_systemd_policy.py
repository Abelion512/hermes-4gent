"""systemd policy values for the gateway unit: watchdog, memory limits, resume timer.

These resolve a systemd setting or write the companion resume units. They live here rather than in
``hermes_cli/gateway.py`` so that file stays inside its line budget, and they import the CLI module
lazily because ``hermes_cli.gateway`` imports this module at import time.
"""

from __future__ import annotations

import logging
import shlex
import sys
from pathlib import Path

logger = logging.getLogger(__name__)


def systemd_watchdog_seconds(hermes_home: str | Path, uid: int | None = None) -> int:
    """Resolve the managed-overlay-aware watchdog setting for a service home run by *uid* (``watchdog_setting``)."""
    from gateway.config import coerce_systemd_watchdog_seconds, load_gateway_config
    from hermes_cli import gateway_service_owner

    try:
        return coerce_systemd_watchdog_seconds(
            gateway_service_owner.watchdog_setting(hermes_home, uid, load_gateway_config)
        )
    except Exception:
        logger.debug("Could not resolve effective systemd watchdog configuration", exc_info=True)
        return 0


def systemd_memory_limits(hermes_home: str | Path) -> tuple[str, str]:
    """``(memory_max, memory_high)`` for the unit, from ``gateway.systemd_memory_*``; empty = not written."""
    from gateway.config import load_gateway_config

    from hermes_constants import get_process_hermes_home

    if Path(hermes_home).expanduser().resolve() != Path(get_process_hermes_home()).expanduser().resolve():
        # A system install for another home: the loader reads this process's home, so any value
        # read here would be someone else's. Leave the limits unwritten instead of writing them.
        return "", ""
    try:
        cfg = load_gateway_config()
    except Exception:
        logger.debug("Could not resolve systemd memory limits for %s", hermes_home, exc_info=True)
        return "", ""
    gateway_cfg = getattr(cfg, "gateway", cfg)
    return (
        str(getattr(gateway_cfg, "systemd_memory_max", "") or ""),
        str(getattr(gateway_cfg, "systemd_memory_high", "") or ""),
    )


def resume_timer_paths(system: bool) -> tuple[Path, Path]:
    from hermes_cli.gateway import get_systemd_unit_path
    from hermes_cli.gateway_systemd_unit_text import RESUME_SERVICE_NAME, RESUME_TIMER_NAME

    unit_dir = get_systemd_unit_path(system=system).parent
    return unit_dir / RESUME_SERVICE_NAME, unit_dir / RESUME_TIMER_NAME


def install_resume_timer(system: bool = False) -> None:
    """Install the companion resume timer beside the gateway unit (user scope; Linux only).

    Without it, an update that stops the gateway and fails to start it again leaves the unit down
    with nothing retrying: ``Restart=`` does not cover a stop the updater asked for.
    """
    if sys.platform != "linux" or system:
        return
    from hermes_cli import gateway as gateway_cli
    from hermes_cli._launchers import installation_command
    from hermes_cli.gateway_systemd_unit_text import render_resume_timer_units

    home = str(gateway_cli.get_hermes_home().resolve())
    resume = installation_command(
        gateway_cli.PROJECT_ROOT,
        [*shlex.split(gateway_cli._profile_arg(home)), "gateway", "resume-if-pending", "--quiet"],
        python=gateway_cli.get_python_path(),
        home=home,
    )
    service_text, timer_text = render_resume_timer_units(gateway_cli._systemd_command(resume))
    service_path, timer_path = resume_timer_paths(system)
    try:
        service_path.parent.mkdir(parents=True, exist_ok=True)
        service_path.write_text(service_text, encoding="utf-8")
        timer_path.write_text(timer_text, encoding="utf-8")
    except OSError as exc:
        gateway_cli.print_warning(f"could not install the gateway resume timer: {exc}")
        return
    gateway_cli._run_systemctl(["daemon-reload"], system=system, check=True, timeout=30)
    gateway_cli._run_systemctl(
        ["enable", "--now", timer_path.name], system=system, check=False, timeout=30
    )


def remove_resume_timer(system: bool = False) -> None:
    from hermes_cli import gateway as gateway_cli

    service_path, timer_path = resume_timer_paths(system)
    if not timer_path.exists() and not service_path.exists():
        return
    gateway_cli._run_systemctl(
        ["disable", timer_path.name], system=system, check=False, timeout=30
    )
    for path in (timer_path, service_path):
        try:
            path.unlink(missing_ok=True)
        except OSError:
            pass
