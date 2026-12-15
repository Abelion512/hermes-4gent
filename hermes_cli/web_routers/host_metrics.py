"""Host metrics for the web app's status line: RAM, load average and CPU temperature.

Three read-only host reads behind ``GET /api/host-metrics``: ``/proc/meminfo``, ``/proc/loadavg``
and the thermal zones under ``/sys/class/thermal``. Nothing here is a secret or session content,
but the route is not public — it is gated like the rest of ``/api/*``.

Every field degrades to ``null`` where the platform does not expose it (macOS and Windows have no
``/proc``), so the widget can render what exists instead of failing the whole read. The reads are
cheap file opens: the widget polls, and this must stay a few milliseconds.
"""

from __future__ import annotations

import os
from datetime import datetime, timezone
from typing import Any, Optional

from fastapi import APIRouter

router = APIRouter()

_MEMINFO_PATH = "/proc/meminfo"
_LOADAVG_PATH = "/proc/loadavg"
_THERMAL_ROOT = "/sys/class/thermal"
# Zone types worth reading first on x86 and on ARM SBCs/phones; the hottest zone is the fallback.
_PREFERRED_ZONE_TYPES = ("x86_pkg_temp", "cpu-thermal", "soc_thermal", "acpitz")


def _read_text(path: str) -> Optional[str]:
    try:
        with open(path, encoding="ascii", errors="replace") as handle:
            return handle.read()
    except OSError:
        return None


def _meminfo_kib() -> dict[str, int]:
    """``/proc/meminfo`` as KiB ints, keyed without the trailing colon. Empty when unreadable."""
    text = _read_text(_MEMINFO_PATH)
    if not text:
        return {}
    values: dict[str, int] = {}
    for line in text.splitlines():
        key, _, rest = line.partition(":")
        field = rest.strip().split(" ")[0] if rest.strip() else ""
        if field.isdigit():
            values[key.strip()] = int(field)
    return values


def _memory_block() -> dict[str, Any]:
    info = _meminfo_kib()
    total_kib = info.get("MemTotal")
    available_kib = info.get("MemAvailable")
    if available_kib is None:
        # Pre-3.14 kernels have no MemAvailable; Free+Buffers+Cached is the documented estimate.
        free = info.get("MemFree")
        if free is not None:
            available_kib = free + info.get("Buffers", 0) + info.get("Cached", 0)
    swap_total_kib, swap_free_kib = info.get("SwapTotal"), info.get("SwapFree")
    used_kib = total_kib - available_kib if total_kib is not None and available_kib is not None else None
    return {
        "total_mb": None if total_kib is None else total_kib // 1024,
        "used_mb": None if used_kib is None else used_kib // 1024,
        "available_mb": None if available_kib is None else available_kib // 1024,
        "percent": None if not total_kib or used_kib is None else round(used_kib * 100.0 / total_kib, 1),
        "swap_used_mb": (
            None if swap_total_kib is None or swap_free_kib is None else (swap_total_kib - swap_free_kib) // 1024
        ),
    }


def _load_block() -> dict[str, Any]:
    try:
        one, five, fifteen = os.getloadavg()
    except (OSError, AttributeError):
        return {"one": None, "five": None, "fifteen": None, "cores": _core_count()}
    return {
        "one": round(one, 2),
        "five": round(five, 2),
        "fifteen": round(fifteen, 2),
        "cores": _core_count(),
    }


def _core_count() -> Optional[int]:
    try:
        return os.cpu_count()
    except (NotImplementedError, OSError):
        return None


def _cpu_temp_c() -> Optional[float]:
    """Hottest CPU-ish thermal zone in °C, preferring the package/cpu zones when the kernel
    names them. ``None`` when the host exposes no usable zone (most VMs, and every non-Linux)."""
    try:
        zones = sorted(os.listdir(_THERMAL_ROOT))
    except OSError:
        return None
    readings: list[tuple[str, float]] = []
    for zone in zones:
        if not zone.startswith("thermal_zone"):
            continue
        base = os.path.join(_THERMAL_ROOT, zone)
        raw = (_read_text(os.path.join(base, "temp")) or "").strip()
        try:
            milli_celsius = int(raw)
        except ValueError:
            continue
        if milli_celsius <= 0:  # unpopulated zones report 0 or a negative sentinel
            continue
        readings.append(((_read_text(os.path.join(base, "type")) or "").strip(), milli_celsius / 1000.0))
    if not readings:
        return None
    for wanted in _PREFERRED_ZONE_TYPES:
        for zone_type, celsius in readings:
            if zone_type == wanted:
                return round(celsius, 1)
    return round(max(celsius for _, celsius in readings), 1)


def collect_host_metrics() -> dict[str, Any]:
    """The status line's host half: memory, load and temperature, each possibly null."""
    return {
        "memory": _memory_block(),
        "load": _load_block(),
        "cpu_temp_c": _cpu_temp_c(),
        "sampled_at": datetime.now(timezone.utc).isoformat(),
    }


@router.get("/api/host-metrics")
def get_host_metrics() -> dict[str, Any]:
    """RAM, load average and CPU temperature for the dashboard status line.

    Synchronous on purpose: FastAPI runs it on the threadpool, so the three small host-file reads
    never block the event loop.
    """
    return collect_host_metrics()
