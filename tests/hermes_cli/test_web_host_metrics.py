"""The web status line's host reads: /proc parsing, thermal zones, and the route.

The numbers themselves come from the host, so these tests drive the parsers with fixtures
(``tmp_path`` standing in for ``/proc`` and ``/sys/class/thermal``) and check the shape the widget
depends on, including the ``None``s a platform without those files must produce.
"""

from __future__ import annotations

import pytest

from hermes_cli.web_routers import host_metrics


@pytest.fixture()
def fake_proc(tmp_path, monkeypatch):
    """A ``/proc/meminfo`` + ``/proc/loadavg`` pair under tmp_path."""
    proc = tmp_path / "proc"
    proc.mkdir()
    (proc / "meminfo").write_text(
        "MemTotal:        8192000 kB\n"
        "MemFree:          512000 kB\n"
        "MemAvailable:    4096000 kB\n"
        "Buffers:          100000 kB\n"
        "Cached:          1000000 kB\n"
        "SwapTotal:       2048000 kB\n"
        "SwapFree:        2048000 kB\n",
        encoding="ascii",
    )
    monkeypatch.setattr(host_metrics, "_MEMINFO_PATH", str(proc / "meminfo"))
    return proc


def test_memory_block_reports_used_and_total_in_mb(fake_proc):
    block = host_metrics._memory_block()

    assert block["total_mb"] == 8000
    assert block["available_mb"] == 4000
    assert block["used_mb"] == 4000
    assert block["percent"] == 50.0
    assert block["swap_used_mb"] == 0


def test_memory_block_estimates_available_when_the_kernel_has_no_memavailable(fake_proc):
    (fake_proc / "meminfo").write_text(
        "MemTotal:        2048000 kB\n"
        "MemFree:          512000 kB\n"
        "Buffers:          100000 kB\n"
        "Cached:           400000 kB\n",
        encoding="ascii",
    )

    block = host_metrics._memory_block()

    # Free + Buffers + Cached = 1_012_000 KiB
    assert block["available_mb"] == 988
    assert block["used_mb"] == 1011  # 1_036_000 KiB floored to whole MB
    # No SwapTotal: the swap figure is unknown, not zero.
    assert block["swap_used_mb"] is None


def test_memory_block_is_all_null_without_proc(monkeypatch):
    monkeypatch.setattr(host_metrics, "_MEMINFO_PATH", "/nonexistent/meminfo")

    assert host_metrics._memory_block() == {
        "total_mb": None, "used_mb": None, "available_mb": None, "percent": None, "swap_used_mb": None,
    }


def test_cpu_temp_prefers_the_package_zone(tmp_path, monkeypatch):
    root = tmp_path / "thermal"
    for index, (zone_type, milli) in enumerate(
        (("acpitz", 41000), ("x86_pkg_temp", 52000), ("iwlwifi", 60000))
    ):
        zone = root / f"thermal_zone{index}"
        zone.mkdir(parents=True)
        (zone / "type").write_text(zone_type + "\n", encoding="ascii")
        (zone / "temp").write_text(f"{milli}\n", encoding="ascii")
    monkeypatch.setattr(host_metrics, "_THERMAL_ROOT", str(root))

    assert host_metrics._cpu_temp_c() == 52.0


def test_cpu_temp_falls_back_to_the_hottest_zone(tmp_path, monkeypatch):
    root = tmp_path / "thermal"
    for index, milli in enumerate((41000, 63000)):
        zone = root / f"thermal_zone{index}"
        zone.mkdir(parents=True)
        (zone / "type").write_text(f"zone{index}\n", encoding="ascii")
        (zone / "temp").write_text(f"{milli}\n", encoding="ascii")
    monkeypatch.setattr(host_metrics, "_THERMAL_ROOT", str(root))

    assert host_metrics._cpu_temp_c() == 63.0


def test_cpu_temp_skips_unpopulated_zones(tmp_path, monkeypatch):
    root = tmp_path / "thermal"
    for index, raw in enumerate(("0\n", "-273000\n", "47000\n")):
        zone = root / f"thermal_zone{index}"
        zone.mkdir(parents=True)
        (zone / "type").write_text("acpitz\n", encoding="ascii")
        (zone / "temp").write_text(raw, encoding="ascii")
    monkeypatch.setattr(host_metrics, "_THERMAL_ROOT", str(root))

    assert host_metrics._cpu_temp_c() == 47.0


def test_cpu_temp_is_none_without_thermal_zones(tmp_path, monkeypatch):
    monkeypatch.setattr(host_metrics, "_THERMAL_ROOT", str(tmp_path / "missing"))

    assert host_metrics._cpu_temp_c() is None


def test_route_is_registered_on_the_api():
    paths = {route.path for route in host_metrics.router.routes}

    assert "/api/host-metrics" in paths
