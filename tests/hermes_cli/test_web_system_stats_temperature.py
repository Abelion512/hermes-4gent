"""``GET /api/system/stats`` reports CPU temperature, and only when it has one.

The status bar's TEMP item reads this field and shows a dash when it is missing,
so the route has to be honest: a container, a VM or a board with no hwmon sensor
reports ``None`` rather than a made-up number, and a sensor that cannot be read
mid-request is not an error for the whole stats payload.
"""

from __future__ import annotations

import pytest


def _stats(monkeypatch, sensors) -> dict:
    psutil = pytest.importorskip("psutil")
    monkeypatch.setattr(psutil, "sensors_temperatures", sensors, raising=False)

    from hermes_cli.web_routers import status

    return status.get_system_stats()


def _sensor(label: str, current: float):
    return type("shwtemp", (), {"label": label, "current": current, "high": None, "critical": None})()


def test_reports_the_hottest_reading(monkeypatch):
    body = _stats(monkeypatch, lambda: {
        "coretemp": [_sensor("Core 0", 48.0), _sensor("Package id 0", 61.5)],
        "nvme": [_sensor("Composite", 39.0)],
    })

    assert body["cpu_temp_c"] == 61.5


def test_a_zero_reading_is_not_a_temperature(monkeypatch):
    body = _stats(monkeypatch, lambda: {"coretemp": [_sensor("Package id 0", 0.0)]})

    assert body["cpu_temp_c"] is None


def test_a_zero_sensor_does_not_mask_a_real_one(monkeypatch):
    body = _stats(monkeypatch, lambda: {
        "coretemp": [_sensor("Core 0", 0.0), _sensor("Package id 0", 44.5)],
    })

    assert body["cpu_temp_c"] == 44.5


def test_reports_none_when_the_host_exposes_no_sensor(monkeypatch):
    body = _stats(monkeypatch, dict)

    assert "cpu_temp_c" in body
    assert body["cpu_temp_c"] is None


def test_reports_none_when_the_sensor_read_fails(monkeypatch):
    def unreadable():
        raise OSError("no hwmon in this container")

    body = _stats(monkeypatch, unreadable)

    assert body["cpu_temp_c"] is None


def test_reports_none_where_psutil_has_no_sensor_api(monkeypatch):
    psutil = pytest.importorskip("psutil")
    monkeypatch.delattr(psutil, "sensors_temperatures", raising=False)

    from hermes_cli.web_routers import status

    assert status.get_system_stats()["cpu_temp_c"] is None
