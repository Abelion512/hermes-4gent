"""Host vitals the status bar reads: a broken sensor is a missing number, never a crash.

`cpu_temperature_c` reads whatever the kernel publishes under hwmon and thermal. Those files are
written by drivers, not by us: a label can carry bytes that are not UTF-8, a value can be empty or
`nan`, and an entry can disappear between the glob and the read. Every one of those has to answer
None — or the chip's other readings — because the same response carries the bar's RAM and VRAM.
"""

import os
from pathlib import Path

import pytest

from hermes_cli.local_runtime.hardware import cpu_temperature_c, load_average


def _roots(tmp_path: Path) -> tuple[Path, Path]:
    hwmon = tmp_path / "hwmon"
    thermal = tmp_path / "thermal"
    hwmon.mkdir()
    thermal.mkdir()
    return hwmon, thermal


def _chip(
    root: Path,
    directory: str,
    chip_name: bytes | str,
    readings: dict[str, tuple[bytes | str, bytes | str | None]],
) -> Path:
    """One chip the way sysfs lays it out: `hwmon0/name` holds the driver's name."""
    chip = root / directory
    chip.mkdir(parents=True)
    (chip / "name").write_bytes(chip_name if isinstance(chip_name, bytes) else chip_name.encode() + b"\n")
    for sensor, (value, label) in readings.items():
        (chip / f"{sensor}_input").write_bytes(value if isinstance(value, bytes) else value.encode())
        if label is not None:
            (chip / f"{sensor}_label").write_bytes(label if isinstance(label, bytes) else label.encode())
    return chip


def test_a_label_that_is_not_utf8_keeps_the_reading(tmp_path: Path) -> None:
    hwmon, thermal = _roots(tmp_path)
    _chip(hwmon, "hwmon0", "k10temp", {"temp1": ("50000\n", b"Caf\xe9\n")})

    assert cpu_temperature_c(hwmon_root=hwmon, thermal_root=thermal) == 50.0


def test_a_chip_name_that_is_not_utf8_does_not_crash(tmp_path: Path) -> None:
    hwmon, thermal = _roots(tmp_path)
    chip = hwmon / "hwmon0"
    chip.mkdir()
    (chip / "name").write_bytes(b"k10\xe9temp\n")
    (chip / "temp1_input").write_text("50000\n")

    assert cpu_temperature_c(hwmon_root=hwmon, thermal_root=thermal) is None


@pytest.mark.parametrize("value", [b"", b"\n", b"nan\n", b"abc\n", b"-50000\n", b"999999999\n"])
def test_a_sensor_that_is_empty_unreadable_or_implausible_is_skipped(tmp_path: Path, value: bytes) -> None:
    hwmon, thermal = _roots(tmp_path)
    _chip(hwmon, "hwmon0", "coretemp", {"temp1": (value, None)})

    assert cpu_temperature_c(hwmon_root=hwmon, thermal_root=thermal) is None


def test_the_package_sensor_beats_a_hotter_core(tmp_path: Path) -> None:
    hwmon, thermal = _roots(tmp_path)
    _chip(
        hwmon,
        "hwmon0",
        "coretemp",
        {"temp1": ("45000\n", "Package id 0\n"), "temp2": ("71000\n", "Core 0\n")},
    )

    assert cpu_temperature_c(hwmon_root=hwmon, thermal_root=thermal) == 45.0


def test_a_chip_without_labels_answers_with_its_hottest_reading(tmp_path: Path) -> None:
    hwmon, thermal = _roots(tmp_path)
    _chip(hwmon, "hwmon0", "cpu_thermal", {"temp1": ("39000\n", None), "temp2": ("41000\n", None)})

    assert cpu_temperature_c(hwmon_root=hwmon, thermal_root=thermal) == 41.0


def test_a_host_with_no_sysfs_at_all_answers_none(tmp_path: Path) -> None:
    assert cpu_temperature_c(hwmon_root=tmp_path / "absent", thermal_root=tmp_path / "absent") is None


def test_a_thermal_zone_without_a_type_is_skipped(tmp_path: Path) -> None:
    hwmon, thermal = _roots(tmp_path)
    zone = thermal / "thermal_zone0"
    zone.mkdir()
    (zone / "temp").write_text("48000\n")

    assert cpu_temperature_c(hwmon_root=hwmon, thermal_root=thermal) is None


def test_load_average_is_none_when_the_host_has_none(monkeypatch: pytest.MonkeyPatch) -> None:
    def missing() -> tuple[float, float, float]:
        raise AttributeError("getloadavg")

    monkeypatch.setattr(os, "getloadavg", missing, raising=False)

    assert load_average() is None


def test_load_average_is_rounded_to_two_places(monkeypatch: pytest.MonkeyPatch) -> None:
    monkeypatch.setattr(os, "getloadavg", lambda: (0.1234, 1.005, 2.0), raising=False)

    assert load_average() == (0.12, 1.0, 2.0)
