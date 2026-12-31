"""Which thermal zone may answer as the CPU's own temperature.

`cpu_temperature_c` reads hwmon first and falls back to a thermal zone. The fallback used to take
the hottest zone of any kind, so a laptop with no coretemp or k10temp chip reported an ACPI zone
or the NVMe drive as its package temperature: a number on screen answering a different question.
Only zones the kernel names after the CPU may answer now, and anything else is None, which the
status bar draws as a dash.
"""

from pathlib import Path

from hermes_cli.local_runtime.hardware import cpu_temperature_c


def _zone(root: Path, name: str, kind: str, millidegrees: int) -> None:
    zone = root / name
    zone.mkdir(parents=True)
    (zone / "type").write_text(f"{kind}\n", encoding="utf-8")
    (zone / "temp").write_text(f"{millidegrees}\n", encoding="utf-8")


def test_a_zone_not_named_after_the_cpu_is_not_the_cpu(tmp_path: Path) -> None:
    hwmon = tmp_path / "hwmon"
    thermal = tmp_path / "thermal"
    hwmon.mkdir()
    thermal.mkdir()

    _zone(thermal, "thermal_zone0", "acpitz", 48_000)
    _zone(thermal, "thermal_zone1", "nvme", 61_000)

    assert cpu_temperature_c(hwmon_root=hwmon, thermal_root=thermal) is None


def test_the_cpu_package_zone_still_answers(tmp_path: Path) -> None:
    hwmon = tmp_path / "hwmon"
    thermal = tmp_path / "thermal"
    hwmon.mkdir()
    thermal.mkdir()

    _zone(thermal, "thermal_zone0", "acpitz", 48_000)
    _zone(thermal, "thermal_zone1", "x86_pkg_temp", 57_500)

    assert cpu_temperature_c(hwmon_root=hwmon, thermal_root=thermal) == 57.5
