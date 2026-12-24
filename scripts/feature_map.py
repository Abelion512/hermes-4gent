#!/usr/bin/env python3
"""Read-only feature map for the current Hermes installation.

Prints a JSON map of the tool catalog: every tool the session can reach (live or
deferred) plus every registered tool this session does not carry (unavailable).
Read-only -- no tool is added, no state is written, no network is used.

Usage:
    python3 scripts/feature_map.py
    python3 scripts/feature_map.py --output PATH
    python3 scripts/feature_map.py --check
    python3 scripts/feature_map.py --check --against PATH

``--check`` validates the map and, with ``--against``, compares the stable subset
(name, access, sorted order) of the visible catalog with that file; it exits
non-zero on drift or a malformed map. ``generated_at`` is metadata only and is
never compared. The ``unavailable`` list is environment-specific (connectors can
register and unregister), so it is validated but not drift-compared.

Descriptions come from tool authors and may be stale or wrong. That is why the map
carries a version and a commit: a consumer must treat it as an estimate, not an
absolute list. The map is a developer/verification aid, not a tool.
"""

from __future__ import annotations

import argparse
import json
import re
import subprocess
import sys
import time
from datetime import UTC, datetime
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))
SCHEMA_VERSION = 1
ACCESSES = ("live", "deferred", "unavailable")


def _first_line(text: str) -> str:
    """Collapse a description to its first line, trimmed."""
    stripped = (text or "").strip()
    return " ".join(stripped.splitlines()[0].split()) if stripped else ""


def _hermes_version() -> str:
    """Read the version from pyproject.toml, not importlib.metadata.

    No install is needed to read the version.
    """
    text = (ROOT / "pyproject.toml").read_text(encoding="utf-8-sig")
    match = re.search(r'^version\s*=\s*"([^"]+)"', text, re.MULTILINE)
    if match is None:
        raise SystemExit("feature_map: no version found in pyproject.toml")
    return match.group(1)


def _commit() -> str | None:
    """Short HEAD, or None when the checkout is not a git repository.

    Retries a transient git failure (a lock or a stalled filesystem on a busy
    machine) a couple of times. A nonzero exit or empty stdout is a real answer:
    this is not a usable checkout, so there is nothing to retry.
    """
    for attempt in range(3):
        try:
            proc = subprocess.run(
                ["git", "-C", str(ROOT), "rev-parse", "--short", "HEAD"],
                capture_output=True, text=True, timeout=20, check=False,
            )
        except subprocess.TimeoutExpired:
            time.sleep(0.25 * (attempt + 1))
            continue
        except OSError:
            return None
        commit = proc.stdout.strip() or None
        if commit:
            return commit
        return None
    return None


def _source(name: str, toolset: str | None, core: set[str]) -> str:
    """Best-effort origin label: core, mcp:<server>, or plugin. Not authoritative."""
    if toolset and toolset.startswith("mcp-"):
        return f"mcp:{toolset[len('mcp-'):]}"
    if name in core or toolset is None:
        return "core"
    return "plugin"


def build_map() -> dict:
    """Build the map from the live tool registry. Read-only; no global state changes."""
    from tools.deferral import (
        is_deferrable_tool_name,
        unavailable_in_session_reason,
    )
    from tools.registry import registry
    from tools.schemas import get_tool_definitions

    defs = get_tool_definitions(quiet_mode=True, skip_tool_search_assembly=True)
    core = set(registry.core_tool_names)

    tools: list[dict] = []
    seen: set[str] = set()
    for tool_def in defs:
        fn = tool_def.get("function") or {}
        name = fn.get("name") or ""
        if not name:
            continue
        if name in seen:
            raise SystemExit(f"feature_map: duplicate tool name in catalog: {name}")
        seen.add(name)
        entry = registry.get_entry(name)
        tools.append({
            "name": name,
            "access": "deferred" if is_deferrable_tool_name(name) else "live",
            "description": _first_line(fn.get("description") or ""),
            "source": _source(name, getattr(entry, "toolset", None), core),
        })
    tools.sort(key=lambda item: item["name"])

    # Registered but not carried by this session: disabled toolsets, offline MCP
    # servers, tools stripped for a subagent. They are not callable here.
    unavailable: list[dict] = []
    for name in sorted(set(registry.get_all_tool_names()) - seen):
        entry = registry.get_entry(name)
        unavailable.append({
            "name": name,
            "access": "unavailable",
            "reason": unavailable_in_session_reason(name),
            "source": _source(name, getattr(entry, "toolset", None), core),
        })

    return {
        "schema_version": SCHEMA_VERSION,
        "generated_at": datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ"),
        "hermes_version": _hermes_version(),
        "commit": _commit(),
        "tool_count": len(tools),
        "tools": tools,
        "unavailable_count": len(unavailable),
        "unavailable": unavailable,
    }


def _stable(data: dict) -> list[tuple[str, str]]:
    """The compared subset: (name, access) for the visible catalog, in output order.

    ``unavailable`` is excluded: connector tools can appear and disappear between
    two reads of the same process, so comparing them would report drift that is
    not a change in what the session can reach.
    """
    return [(item["name"], item["access"]) for item in data.get("tools", [])]


def _validate(data: dict) -> list[str]:
    """Return schema/invariants problems; empty means the map is well-formed."""
    problems: list[str] = []
    if data.get("schema_version") != SCHEMA_VERSION:
        problems.append(f"schema_version is not {SCHEMA_VERSION}")
    tools = data.get("tools")
    unavailable = data.get("unavailable")
    if not isinstance(tools, list) or not isinstance(unavailable, list):
        return problems + ["tools and unavailable must be lists"]
    if data.get("tool_count") != len(tools):
        problems.append("tool_count != len(tools)")
    if data.get("unavailable_count") != len(unavailable):
        problems.append("unavailable_count != len(unavailable)")

    names = [item.get("name") for item in tools]
    if len(names) != len(set(names)):
        problems.append("duplicate tool names in tools")
    all_names = names + [item.get("name") for item in unavailable]
    if len(all_names) != len(set(all_names)):
        problems.append("duplicate tool names across tools and unavailable")
    if names != sorted(names):
        problems.append("tools is not sorted by name")
    saved_names = [item.get("name") for item in unavailable]
    if saved_names != sorted(saved_names):
        problems.append("unavailable is not sorted by name")

    for bucket, items in (("tools", tools), ("unavailable", unavailable)):
        for item in items:
            name = item.get("name") or "<unnamed>"
            if item.get("access") not in ACCESSES:
                problems.append(f"{name}: invalid access {item.get('access')!r}")
            if bucket == "tools" and not item.get("description"):
                problems.append(f"{name}: missing description")
            if bucket == "unavailable" and not item.get("reason"):
                problems.append(f"{name}: missing reason")
    return problems


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(
        description="Print the read-only Hermes tool feature map as JSON."
    )
    parser.add_argument(
        "--check",
        action="store_true",
        help="validate the map; with --against, compare the stable subset",
    )
    parser.add_argument("--against", metavar="PATH",
                        help="JSON map to compare against in --check mode")
    parser.add_argument(
        "--output", metavar="PATH", help="write the map to PATH instead of stdout"
    )
    args = parser.parse_args(argv)

    data = build_map()
    problems = _validate(data)
    if args.check:
        if problems:
            for problem in problems:
                print(f"feature_map: {problem}", file=sys.stderr)
            return 1
        if args.against:
            try:
                expected = json.loads(Path(args.against).read_text(encoding="utf-8-sig"))
            except (OSError, json.JSONDecodeError) as exc:
                print(
                    f"feature_map: cannot read --against {args.against}: {exc}",
                    file=sys.stderr,
                )
                return 2
            fixture_problems = _validate(expected)
            if fixture_problems:
                for problem in fixture_problems:
                    print(f"feature_map: fixture: {problem}", file=sys.stderr)
                return 2
            live, saved = _stable(data), _stable(expected)
            if live != saved:
                missing = sorted(set(saved) - set(live))
                added = sorted(set(live) - set(saved))
                print(
                    f"feature_map: drift: {len(missing)} missing, {len(added)} extra",
                    file=sys.stderr,
                )
                for name, access in missing[:20]:
                    print(f"  missing: {name} ({access})", file=sys.stderr)
                for name, access in added[:20]:
                    print(f"  extra: {name} ({access})", file=sys.stderr)
                return 1
        return 0

    if args.output:
        Path(args.output).write_text(
            json.dumps(data, indent=2, sort_keys=True) + "\n", encoding="utf-8"
        )
        print(f"feature_map: wrote {args.output}", file=sys.stderr)
        return 0

    json.dump(data, sys.stdout, indent=2, sort_keys=True)
    sys.stdout.write("\n")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())