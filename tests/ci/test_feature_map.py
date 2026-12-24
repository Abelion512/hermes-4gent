"""scripts/feature_map.py: the read-only tool catalog map (offline, no model).

The script is imported once and exercised in-process: importing the tool registry
is the expensive part, so a subprocess per test would pay it repeatedly. The
``--help`` entry point is still exercised as a real subprocess.
"""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
SCRIPT = REPO / "scripts" / "feature_map.py"

SPEC = importlib.util.spec_from_file_location("feature_map_script", SCRIPT)
assert SPEC is not None and SPEC.loader is not None
fm = importlib.util.module_from_spec(SPEC)
SPEC.loader.exec_module(fm)

# Credential-shaped values, not the bare words: a tool description may say "auth token"
# without embedding a secret. A 16+ char value after a key assignment is what we flag.
SECRET_PATTERNS = (
    re.compile(r"sk-[A-Za-z0-9_-]{16,}"),
    re.compile(r"(?i)\bapi[_-]?key\b\s*[:=]\s*[\"']?[A-Za-z0-9/_+-]{16,}"),
    re.compile(r"(?i)\btoken\b\s*[:=]\s*[\"']?[A-Za-z0-9/_+-]{16,}"),
    re.compile(r"(?i)\bauthorization\b\s*[:=]\s*\S+"),
)


@pytest.fixture(scope="module")
def feature_map() -> dict:
    return fm.build_map()


def _defs_names() -> set[str]:
    from tools.schemas import get_tool_definitions

    defs = get_tool_definitions(quiet_mode=True, skip_tool_search_assembly=True)
    return {td["function"]["name"] for td in defs if td.get("function", {}).get("name")}


def test_cli_entry_point_prints_help():
    proc = subprocess.run(
        [sys.executable, str(SCRIPT), "--help"],
        capture_output=True, text=True, timeout=60, check=False,
    )
    assert proc.returncode == 0, proc.stderr
    assert "feature map" in proc.stdout.lower()


def test_check_passes_on_this_repo(feature_map):
    assert fm.main(["--check"]) == 0
    assert feature_map["tool_count"] == len(_defs_names())


def test_tool_set_matches_the_catalog_exactly(feature_map):
    names = [tool["name"] for tool in feature_map["tools"]]
    assert len(names) == len(set(names)), "duplicate names in tools"
    assert set(names) == _defs_names(), "tools must equal get_tool_definitions(...)"
    assert feature_map["tool_count"] == len(names)

    unavailable = [tool["name"] for tool in feature_map["unavailable"]]
    assert len(unavailable) == len(set(unavailable)), "duplicate names in unavailable"
    overlap = set(names) & set(unavailable)
    assert not overlap, (
        f"a tool cannot be live/deferred and unavailable: {sorted(overlap)}"
    )
    assert feature_map["unavailable_count"] == len(unavailable)


def test_metadata_is_current(feature_map):
    import tomllib

    pyproject = tomllib.loads((REPO / "pyproject.toml").read_text(encoding="utf-8"))
    assert feature_map["schema_version"] == 1
    assert feature_map["hermes_version"] == pyproject["project"]["version"]

    commit = subprocess.run(
        ["git", "-C", str(REPO), "rev-parse", "--short", "HEAD"],
        capture_output=True, text=True, check=False,
    )
    assert feature_map["commit"] == (commit.stdout.strip() or None)


def test_check_fails_when_a_tool_is_removed(feature_map, tmp_path, capsys):
    fixture = json.loads(json.dumps(feature_map))
    dropped = fixture["tools"][0]["name"]
    fixture["tools"] = fixture["tools"][1:]
    fixture["tool_count"] = len(fixture["tools"])
    path = tmp_path / "map.json"
    path.write_text(json.dumps(fixture), encoding="utf-8")

    assert fm.main(["--check", "--against", str(path)]) == 1
    err = capsys.readouterr().err
    assert "drift" in err.lower()
    assert dropped in err


def test_check_passes_on_an_equivalent_fixture(feature_map, tmp_path):
    # generated_at differs; the stable subset must not.
    path = tmp_path / "map.json"
    path.write_text(json.dumps(feature_map), encoding="utf-8")
    assert fm.main(["--check", "--against", str(path)]) == 0


def test_output_writes_json(feature_map, tmp_path, capsys):
    path = tmp_path / "map.json"
    assert fm.main(["--output", str(path)]) == 0
    assert capsys.readouterr().out == ""
    data = json.loads(path.read_text(encoding="utf-8"))
    assert data["tools"] == feature_map["tools"]
    assert data["unavailable_count"] == len(data["unavailable"])
    assert data["tool_count"] == len(data["tools"])


def test_check_rejects_a_malformed_fixture(feature_map, tmp_path, capsys):
    fixture = json.loads(json.dumps(feature_map))
    fixture["tools"][0]["access"] = "sometimes"
    path = tmp_path / "map.json"
    path.write_text(json.dumps(fixture), encoding="utf-8")

    assert fm.main(["--check", "--against", str(path)]) == 2
    assert "invalid access" in capsys.readouterr().err


def test_output_contains_no_secret_values(feature_map):
    blob = json.dumps(feature_map)
    for pattern in SECRET_PATTERNS:
        match = pattern.search(blob)
        assert match is None, f"secret-shaped value in map: {pattern.pattern}"