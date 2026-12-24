"""Tests for the correction-to-rule skill and its append-only ledger.

Offline: the ledger is a local JSONL file with no model call. The skill is
checked against the mechanical authoring rules in
``tests/skills/test_authoring_standards.py``; this file checks the behavior
the skill depends on.
"""

from __future__ import annotations

import importlib.util
import json
import re
import subprocess
import sys
from collections import Counter
from pathlib import Path

import hermes_yaml as yaml
import pytest

REPO = Path(__file__).resolve().parents[2]
SKILL_DIR = REPO / "skills/productivity/correction-to-rule"
SKILL_MD = SKILL_DIR / "SKILL.md"
LEDGER_PY = SKILL_DIR / "scripts/ledger.py"

MARKETING = re.compile(
    r"\b(powerful|comprehensive|seamless|revolutionary|cutting-edge|state-of-the-art)\b",
    re.IGNORECASE,
)
MACHINE_LOCAL = re.compile(r"/home/(?!runner\b)[a-z0-9_-]+/|[A-Z]:\\+Users\\+(?!<)")


def _load_ledger():
    spec = importlib.util.spec_from_file_location("correction_rule_ledger", LEDGER_PY)
    assert spec and spec.loader
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _frontmatter():
    content = SKILL_MD.read_text(encoding="utf-8")
    assert content.startswith("---"), "SKILL.md must start with ---"
    match = re.search(r"\n---\s*\n", content[3:])
    assert match, "SKILL.md frontmatter must be closed"
    fm = yaml.safe_load(content[3 : match.start() + 3])
    assert isinstance(fm, dict)
    return fm, content


def run_ledger(path: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [sys.executable, str(LEDGER_PY), "--ledger", str(path), *args],
        capture_output=True,
        check=False,
        text=True,
    )


def test_skill_frontmatter_meets_hardlines():
    fm, content = _frontmatter()
    assert fm["name"] == "correction-to-rule"
    description = str(fm["description"])
    assert len(description) <= 60
    assert description.endswith(".")
    assert not MARKETING.search(description)
    for field in ("version", "author", "license", "platforms"):
        assert field in fm, field
    assert fm["metadata"]["hermes"]["tags"]
    assert not MACHINE_LOCAL.search(content), (
        "SKILL.md must not contain machine-local paths"
    )


def test_ledger_groups_similar_and_separates_different(tmp_path):
    path = tmp_path / "ledger.jsonl"
    similar = [
        "don't use pip install in this project",
        "please don't pip install packages here",
        "avoid pip install in the repo",
    ]
    different = "rename the report output to CSV"
    for text in [*similar, different]:
        result = run_ledger(path, "add", "--text", text)
        assert result.returncode == 0, result.stderr

    data = json.loads(run_ledger(path, "query", "--json").stdout)
    counts = Counter(record["class"] for record in data)
    assert max(counts.values()) == 3
    assert len(counts) == 2
    assert all(record["status"] == "proposed" for record in data)
    assert data[0]["text"] == similar[0]

    suggestion = run_ledger(path, "suggest-class", "please pip install this now")
    assert suggestion.stdout.strip() == "class-pip-install"
    novel = "use a different font in the slide"
    different_suggestion = run_ledger(path, "suggest-class", novel)
    assert different_suggestion.stdout.strip() == "new"


def test_rejected_entry_is_not_a_rule(tmp_path):
    path = tmp_path / "ledger.jsonl"
    assert (
        run_ledger(
            path,
            "add",
            "--class",
            "pip-install",
            "--text",
            "don't use pip install in this project",
            "--rule",
            "Use uv pip install or edit requirements.txt.",
        ).returncode
        == 0
    )
    assert (
        run_ledger(
            path,
            "add",
            "--class",
            "report-output",
            "--text",
            "rename the report output to CSV",
            "--rule",
            "Rename the report output to CSV.",
        ).returncode
        == 0
    )
    assert run_ledger(path, "status", "c-0001", "--status", "approved").returncode == 0
    assert (
        run_ledger(
            path,
            "status",
            "c-0002",
            "--status",
            "rejected",
            "--reason",
            "different failure",
        ).returncode
        == 0
    )

    ledger = _load_ledger()
    data = json.loads(run_ledger(path, "query", "--json").stdout)
    by_id = {record["id"]: record for record in data}
    assert by_id["c-0001"]["status"] == "approved"
    assert by_id["c-0002"]["status"] == "rejected"

    approved = ledger.approved_rules(data)
    assert [record["rule"] for record in approved] == [
        "Use uv pip install or edit requirements.txt."
    ]
    assert "Rename the report output to CSV." not in json.dumps(approved)

    cli_approved = json.loads(
        run_ledger(path, "query", "--status", "approved", "--json").stdout
    )
    assert [record["id"] for record in cli_approved] == ["c-0001"]
    assert "Rename the report output to CSV." not in json.dumps(cli_approved)


def test_ledger_never_deletes_an_entry(tmp_path):
    path = tmp_path / "ledger.jsonl"
    assert (
        run_ledger(
            path,
            "add",
            "--class",
            "pip-install",
            "--text",
            "don't use pip install in this project",
            "--rule",
            "Use uv pip install.",
        ).returncode
        == 0
    )
    assert (
        run_ledger(
            path,
            "add",
            "--class",
            "report-output",
            "--text",
            "rename the report output to CSV",
        ).returncode
        == 0
    )

    raw_before = path.read_text()
    assert run_ledger(path, "status", "c-0001", "--status", "approved").returncode == 0
    raw_after = path.read_text()
    assert raw_after.startswith(raw_before), "status changes must append, not rewrite"

    ledger = _load_ledger()
    events = ledger.load_events(path)
    corrections = [event for event in events if event.get("type") == "correction"]
    assert [event["text"] for event in corrections] == [
        "don't use pip install in this project",
        "rename the report output to CSV",
    ]
    assert all(event.get("type") != "delete" for event in events)
    records = ledger.load_records(path)
    assert records[0]["text"] == "don't use pip install in this project"
    assert records[0]["status"] == "approved"
