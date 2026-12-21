"""The companion resume timer installed beside the gateway unit."""

from hermes_cli.gateway_systemd_unit_text import (
    RESUME_SERVICE_NAME,
    RESUME_TIMER_NAME,
    render_resume_timer_units,
)


def test_timer_asks_once_a_minute_and_points_at_the_oneshot():
    service, timer = render_resume_timer_units("/opt/hermes/bin/hermes gateway resume-if-pending --quiet")

    assert "OnUnitInactiveSec=60s" in timer
    assert f"Unit={RESUME_SERVICE_NAME}" in timer
    assert "WantedBy=timers.target" in timer
    assert "Type=oneshot" in service
    assert "ExecStart=/opt/hermes/bin/hermes gateway resume-if-pending --quiet" in service


def test_unit_names_are_the_pair_the_installer_writes():
    assert RESUME_SERVICE_NAME == "hermes-gateway-resume.service"
    assert RESUME_TIMER_NAME == "hermes-gateway-resume.timer"
