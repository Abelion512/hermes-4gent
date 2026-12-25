"""The update's gateway recovery outlives the updater (issue #393).

Before this, the restart phase lived inside the update process: when the updater died after the
deliberate stop, nothing started the gateway again, and on a host whose only launch was that
gateway no later launch existed to consume the durable pause record. The webapp's terminal runs
through the gateway, so the one surface left was a shell on the machine.
"""

import subprocess


from hermes_cli import update_recovery_watchdog as watchdog

_UNIT = {"kind": "systemd", "unit": "hermes-gateway.service", "scope": "user", "pid": 4242}


class _Recorder:
    """Stands in for subprocess.run: records commands, answers with a chosen returncode."""

    def __init__(self, returncode: int = 0) -> None:
        self.calls: list[list[str]] = []
        self.returncode = returncode

    def __call__(self, cmd, **_kwargs):
        self.calls.append(list(cmd))
        return subprocess.CompletedProcess(cmd, self.returncode, "", "")


def test_arm_creates_a_transient_timer_that_starts_the_gateway():
    recorder = _Recorder()

    name = watchdog.arm(_UNIT, delay_s=42, launcher=["/opt/hermes/bin/hermes"], run=recorder)

    assert name == watchdog.timer_name("hermes-gateway.service")
    command = recorder.calls[0]
    assert command[:3] == ["systemd-run", "--user", "--collect"]
    assert f"--unit={name}" in command
    assert "--on-active=42s" in command
    # The recovery is a plain launch, so the pause record's own rules decide what it does.
    assert command[-3:] == ["/opt/hermes/bin/hermes", "gateway", "start"]


def test_arm_returns_none_and_raises_nothing_when_the_timer_cannot_be_created(monkeypatch):
    """A host without a user session must keep the old behaviour, not fail the pause."""
    assert watchdog.arm(_UNIT, run=_Recorder(returncode=1)) is None
    assert watchdog.arm(_UNIT, run=lambda *_a, **_k: None) is None
    assert watchdog.arm(_UNIT, run=lambda *_a, **_k: (_ for _ in ()).throw(OSError("no systemd-run"))) is None


def test_a_bare_gateway_or_a_launchd_job_is_left_to_its_own_path():
    assert watchdog.arm({"kind": "launchd", "label": "com.hermes.gateway"}) is None
    assert watchdog.arm({"pid": 4242}) is None


def test_disarm_cancels_the_timer_by_name():
    recorder = _Recorder()
    watchdog.disarm(watchdog.timer_name("hermes-gateway.service"), run=recorder)

    assert recorder.calls[0][:4] == ["systemctl", "--user", "stop", f"{watchdog.timer_name('hermes-gateway.service')}.timer"]
    assert recorder.calls[1][:4] == ["systemctl", "--user", "reset-failed", f"{watchdog.timer_name('hermes-gateway.service')}.timer"]


def test_disarm_without_a_name_does_nothing():
    recorder = _Recorder()
    watchdog.disarm(None, run=recorder)
    assert recorder.calls == []


def test_the_stop_path_arms_the_watchdog_before_the_unit_is_stopped(monkeypatch):
    """The ordering is the whole fix: armed first, so a death after the stop still recovers."""
    from hermes_cli import update_cmd_posix_pause as pause

    order: list[str] = []
    monkeypatch.setattr(watchdog, "arm", lambda unit, **_k: order.append(f"arm:{unit['unit']}"))
    monkeypatch.setattr(pause, "_manage_cmd", lambda scope: ["systemctl", "--user"])
    monkeypatch.setattr(pause, "_scope_cmd", lambda unit: ["systemctl", "--user"])
    monkeypatch.setattr(
        "hermes_cli.update_cmd_fleet_unit_budget.run_unit_job",
        lambda *a, **k: order.append("stop") or subprocess.CompletedProcess(a, 0, "", ""),
    )

    pause._stop_unit(dict(_UNIT))

    assert order == ["arm:hermes-gateway.service", "stop"]


def test_a_successful_restart_disarms_the_watchdog(monkeypatch):
    from hermes_cli import update_cmd_fleet as fleet

    disarmed: list[str] = []
    monkeypatch.setattr(watchdog, "disarm", lambda name, **_k: disarmed.append(name))
    monkeypatch.setattr(fleet, "_systemd_gateway_unit_listings", lambda on_timeout: [
        ("user", ["systemctl", "--user"], subprocess.CompletedProcess([], 0, "hermes-gateway.service loaded active running\n", "")),
    ])

    def _restart(svc_name, **_kwargs):
        _kwargs["restarted_services"].append(svc_name)

    monkeypatch.setattr(fleet, "_restart_one_systemd_gateway_unit", _restart)
    monkeypatch.setattr("hermes_cli.update_cmd_posix_pause.already_restarted", lambda: {"units": set()})
    monkeypatch.setattr("hermes_cli.gateway.supports_systemd_services", lambda: True)
    monkeypatch.setattr("hermes_cli.gateway._ensure_user_systemd_env", lambda: None)

    restarted_services: list[str] = []
    fleet._restart_systemd_gateway_units(restarted_services, [], set(), drain_budget=1.0)

    assert watchdog.timer_name("hermes-gateway") in disarmed


def test_a_unit_that_did_not_come_back_keeps_its_watchdog(monkeypatch):
    """The timer is the recovery: disarming it for a failed restart would leave the host down."""
    from hermes_cli import update_cmd_fleet as fleet

    disarmed: list[str] = []
    monkeypatch.setattr(watchdog, "disarm", lambda name, **_k: disarmed.append(name))
    monkeypatch.setattr(fleet, "_systemd_gateway_unit_listings", lambda on_timeout: [
        ("user", ["systemctl", "--user"], subprocess.CompletedProcess([], 0, "hermes-gateway.service loaded active running\n", "")),
    ])
    monkeypatch.setattr(fleet, "_restart_one_systemd_gateway_unit", lambda svc_name, **kwargs: None)
    monkeypatch.setattr("hermes_cli.update_cmd_posix_pause.already_restarted", lambda: {"units": set()})
    monkeypatch.setattr("hermes_cli.gateway.supports_systemd_services", lambda: True)
    monkeypatch.setattr("hermes_cli.gateway._ensure_user_systemd_env", lambda: None)

    fleet._restart_systemd_gateway_units([], [], set(), drain_budget=1.0)

    assert disarmed == []


def test_the_fallback_launcher_calls_the_console_entry_point(monkeypatch):
    """There is no hermes_cli/__main__.py: `python -m hermes_cli` would die before starting anything."""
    monkeypatch.setattr(watchdog.shutil, "which", lambda name: None)

    launcher = watchdog._launcher()

    assert launcher[0] == watchdog.sys.executable
    assert launcher[1] == "-c"
    assert "hermes_cli.main import main" in launcher[2]
