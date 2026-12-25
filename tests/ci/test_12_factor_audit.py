"""Documentation consistency for the 12-factor audit (offline, no model).

This is a documentation citation test, not a behavior test. It reads the audit page
and the source files it cites so a stale line number or an unsupported status cannot
survive a refactor. The "never read source in tests" rule targets tests that infer
implementation behavior from file text; here the file text is the thing under audit.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]
AUDIT = REPO / "apps/docs/content/en/developer-guide/12-factor-audit.md"
AGENT_LOOP = REPO / "apps/docs/content/en/developer-guide/agent-loop.md"

STATUSES = {"Ada", "Parsial", "Tidak"}
ROW = re.compile(r"^\|\s*(\d+)\s*\|(.*)\|$")
CITATION = re.compile(r"`([^`]+):(\d+)(?:-(\d+))?`")


def _rows() -> list[tuple[int, str, str, str, str]]:
    rows = []
    for line in AUDIT.read_text(encoding="utf-8").splitlines():
        match = ROW.match(line)
        if not match or not match.group(1).strip().isdigit():
            continue
        cells = [cell.strip() for cell in match.group(2).split("|")]
        if len(cells) != 4:
            continue
        number = int(match.group(1))
        factor, status, evidence, fix = cells
        rows.append((number, factor, status, evidence, fix))
    return rows


def _citations(text: str) -> list[tuple[Path, int, int]]:
    found = []
    for match in CITATION.finditer(text):
        raw, start, end = match.group(1), int(match.group(2)), match.group(3)
        path = REPO / raw
        assert path.is_file(), f"cited file does not exist: {raw}"
        lines = path.read_text(encoding="utf-8").splitlines()
        last = int(end) if end else start
        assert 1 <= start <= last <= len(lines), (
            f"{raw}:{start}-{end} outside the file ({len(lines)} lines)"
        )
        for number in range(start, last + 1):
            assert lines[number - 1].strip(), f"{raw}:{number} is empty"
        found.append((path, start, last))
    return found


def test_audit_has_twelve_factors_with_valid_statuses():
    rows = _rows()
    numbers = [row[0] for row in rows]
    assert numbers == list(range(1, 13)), "the audit must list factors 1-12 once each"
    for number, _factor, status, evidence, _fix in rows:
        assert status in STATUSES, f"factor {number}: unknown status {status!r}"
        assert evidence, f"factor {number}: status without evidence"
        assert CITATION.search(evidence), f"factor {number}: evidence has no file:line"


def test_every_cited_line_exists_and_is_non_empty():
    cited = _citations(AUDIT.read_text(encoding="utf-8"))
    assert cited, "the audit cites no file:line at all"


def test_partial_statuses_carry_a_fix():
    for number, _factor, status, _evidence, fix in _rows():
        if status == "Parsial":
            assert fix and fix != "—", (
                f"factor {number}: Parsial without a proposed fix"
            )


def test_agent_loop_links_the_audit_page():
    text = AGENT_LOOP.read_text(encoding="utf-8")
    assert "./12-factor-audit.md" in text, "agent-loop.md must link the audit page"
    assert (AGENT_LOOP.parent / "12-factor-audit.md").is_file()


def test_static_reading_is_labeled():
    text = AUDIT.read_text(encoding="utf-8").lower()
    assert "static reading" in text, "the audit must label statuses as a static reading"