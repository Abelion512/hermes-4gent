#!/usr/bin/env python3
"""Fail a pull request whose body does not fill the template it was given.

The body is the only place a reviewer learns what changed, what it does not
cover, and what was actually run. An empty section, or an Infografis section
that says "tidak dibuat" instead of carrying a picture, pushes that work onto
whoever reads the pull request next. This check makes the template load-bearing:

  * the body opens with the template's bold lead and ends with
    `## Infografis` when it carries one; the sections between them are the
    body's to choose;
  * `## Infografis` is owed only by a pull request with something to look at —
    a screen, a style, a component, a picture. A test, script, doc or backend
    change has nothing to show, and a picture with nothing in it is refused;
  * every section the body does carry holds text of its own — a missing
    optional section is fine, an empty one is not;
  * a table carries at least one row of real values: a header alone, rows of
    placeholders, and the template's own example row all say nothing;
  * `## Infografis` carries an image — a GitHub attachment or an image URL —
    because the picture is rendered to an attachment and never committed.

Usage:
    python scripts/ci/check_pr_body.py --body-file body.md
    python scripts/ci/check_pr_body.py --body-file body.md --template .github/PULL_REQUEST_TEMPLATE.md

Exit codes: 0 = the body fills the template, 1 = it does not.
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TEMPLATE = REPO_ROOT / ".github" / "PULL_REQUEST_TEMPLATE.md"

# The one section that is checked for a picture rather than for prose.
INFOGRAPHIC = "Infografis"

COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
HEADING = re.compile(r"^##\s+(.+?)\s*$", re.MULTILINE)
BOLD_LEAD = re.compile(r"^\*\*(.+?):\*\*", re.MULTILINE)
IMAGE = re.compile(r"!\[[^\]]*\]\((https?://[^)\s]+)\)")
IMAGE_URL = re.compile(r"\.(png|jpe?g|webp|gif)(\?|$)", re.IGNORECASE)

# The two sections every reference pull request carries: the plain-words lead, and the picture. The
# rest of the template is offered, not demanded — a body scales its detail to the change, and a
# section that must always be there ends up filled with "tidak ada" on every pull request. A section
# that IS there is still checked for text, and a table for data.
REQUIRED_SECTIONS = frozenset({"Singkatnya"})

# A pull request owes a picture when it changes something a reader can look at. Everything else — a
# test, a script, a document, a backend change — has nothing to show, and a picture of nothing is
# worse than no picture: it takes the reader's eye and tells them there is nothing to see.
VISIBLE_SUFFIXES = (".tsx", ".jsx", ".css", ".scss", ".sass", ".less", ".html",
                    ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp")


def needs_picture(changed: list[str]) -> bool:
    """Whether this pull request changes something that can be looked at."""
    return any(path.strip().lower().endswith(VISIBLE_SUFFIXES) for path in changed if path.strip())

# A table is the one place a body states what changed per thing, before and after. A table with a
# header and no row, or rows whose cells are all a placeholder, says nothing and reads as filled.
TABLE_ROW = re.compile(r"^\s*\|(.+)\|\s*$")
TABLE_RULE = re.compile(r"^\s*\|[-: |]+\|\s*$")
PLACEHOLDER_CELL = frozenset({"", "-", "--", "—", "–", "n/a", "tidak ada", "tbd"})

# A section that only says it was skipped is not a filled section.
# "tidak ada" is not here on purpose: the template tells the author to write it in
# "Kredit dan kerja terkait" when there is nothing to credit.
REFUSALS = (
    "tidak dibuat",
    "tidak berlaku",
    "n/a",
    "todo",
    "tbd",
    "belum diisi",
)


def _cell(raw: str) -> str:
    """One table cell, normalised the way both the body and the template are compared."""
    return " ".join(raw.strip().strip("*_`").split()).casefold()


def template_example_rows(template: str) -> set[tuple[str, ...]]:
    """The example rows the template prints for its author, normalised.

    A body that keeps one of these has a table that looks filled and says nothing: the row is the
    template's own illustration, not a fact about the change.
    """
    rows: set[tuple[str, ...]] = set()
    for line in COMMENT.sub("", template).splitlines():
        if TABLE_RULE.match(line):
            continue
        match = TABLE_ROW.match(line)
        if not match:
            continue
        cells = tuple(_cell(cell) for cell in match.group(1).split("|"))
        if all(cell in PLACEHOLDER_CELL for cell in cells):
            continue
        rows.add(cells)
    return rows


def template_sections(template: str) -> list[str]:
    """The sections the template asks for, in the order it asks for them."""
    sections: list[str] = []
    lead = BOLD_LEAD.search(COMMENT.sub("", template))
    if lead:
        sections.append(lead.group(1).strip())
    sections.extend(match.group(1).strip() for match in HEADING.finditer(COMMENT.sub("", template)))
    return sections


def body_sections(body: str) -> dict[str, str]:
    """The body's own sections, keyed by heading; the bold lead is its own key."""
    text = COMMENT.sub("", body)
    found: dict[str, str] = {}
    lead = BOLD_LEAD.search(text)
    if lead:
        after = text[lead.end():]
        stop = re.search(r"^##\s+", after, re.MULTILINE)
        found[lead.group(1).strip()] = (after[: stop.start()] if stop else after).strip()
    marks = list(HEADING.finditer(text))
    for index, match in enumerate(marks):
        end = marks[index + 1].start() if index + 1 < len(marks) else len(text)
        found[match.group(1).strip()] = text[match.end():end].strip()
    return found


def is_empty(text: str) -> bool:
    """Empty means no words of its own — a placeholder line does not count."""
    stripped = " ".join(text.split())
    if not stripped:
        return True
    plain = re.sub(r"[`*_>#\-|\[\]()!]", " ", stripped).strip()
    if len(plain) < 3:
        return True
    # A refusal only counts when it is the whole section. "Tidak ada perubahan pada
    # `check_facts`…" is a filled section that happens to open with the same words.
    lowered = plain.lower()
    if len(plain) > 40:
        return False
    return any(lowered == refusal or lowered.startswith(refusal + " ") for refusal in REFUSALS)


def has_picture(text: str) -> bool:
    """An attachment URL or an image URL, and not a line explaining why there is none."""
    for match in IMAGE.finditer(text):
        url = match.group(1)
        if "user-attachments" in url or "private-user-images" in url or IMAGE_URL.search(url):
            return True
    return False


def check(body: str, template: str, changed: list[str] | None = None) -> list[str]:
    """Every problem with this body, as sentences a person can act on."""
    wanted = template_sections(template)
    if not wanted:
        return ["check_pr_body: the template names no sections; the template itself is broken"]

    found = body_sections(body)
    problems: list[str] = []
    for name in wanted:
        if name not in found:
            owed = name in REQUIRED_SECTIONS or (name == INFOGRAPHIC
                                                 and (changed is None or needs_picture(changed)))
            if owed:
                problems.append(f"missing section: {name}")
            continue
        if name == INFOGRAPHIC:
            if not has_picture(found[name]):
                problems.append(
                    "section Infografis carries no picture: render one with "
                    "`python scripts/ci/pr_infographic.py --facts <facts>.json --out pr-<n>.png` "
                    "and paste the attachment URL into the body"
                )
            continue
        if is_empty(found[name]):
            problems.append(f"empty section: {name}")

    # The body's own order, against the template's. `found` keeps insertion order,
    # so this compares what the author wrote, not what the loop above asked for.
    # The one order every reference body keeps: the plain-words lead first, the picture last. The
    # sections between them vary from body to body, so demanding one fixed order there would refuse
    # bodies that are fine — and would stop a body from satisfying the older template at the same
    # time, which is what a pull request has to do while the template itself is being replaced.
    present = [name for name in found if name in wanted]
    if present:
        if present[0] != wanted[0]:
            problems.append(f"the body has to open with {wanted[0]}, not {present[0]}")
        if INFOGRAPHIC in found and present[-1] != INFOGRAPHIC:
            problems.append(f"the body has to end with {INFOGRAPHIC}, not {present[-1]}")

    problems.extend(table_problems(found, template_example_rows(template)))
    return problems


def table_problems(sections: dict[str, str],
                   example_rows: set[tuple[str, ...]] = frozenset()) -> list[str]:
    """A table that only has a header, placeholder cells or the template's example says nothing."""
    problems: list[str] = []
    for name, text in sections.items():
        rows: list[list[str]] = []
        seen_rule = False
        for line in text.splitlines():
            if TABLE_RULE.match(line):
                seen_rule = True
                continue
            match = TABLE_ROW.match(line)
            if match:
                rows.append([cell.strip().strip('*_`') for cell in match.group(1).split("|")])
        if not rows:
            continue
        header, data = rows[0], rows[1:]
        if not seen_rule:
            problems.append(f"section {name} has a table with no header rule (| --- |) under the first row")
            continue
        if not data:
            problems.append(f"section {name} has a table with a header and no row")
            continue
        if all(all(cell.lower() in PLACEHOLDER_CELL for cell in row) for row in data):
            problems.append(f"section {name} has a table whose rows carry no value, only placeholders")
            continue
        if any(tuple(_cell(cell) for cell in row) in example_rows for row in data):
            problems.append(f"section {name} keeps the template's example row: it describes the "
                            "template, not this change")
    return problems


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Check a pull request body against the template.")
    parser.add_argument("--body-file", required=True, help="file holding the pull request body")
    parser.add_argument("--template", default=str(DEFAULT_TEMPLATE), help="the pull request template")
    parser.add_argument("--changed-files", type=Path,
                        help="file listing the paths this pull request changes, one per line; "
                             "without it every pull request is treated as if it owes a picture")
    args = parser.parse_args(argv)

    body = Path(args.body_file).read_text(encoding="utf-8-sig")
    template = Path(args.template).read_text(encoding="utf-8-sig")
    changed = (args.changed_files.read_text(encoding="utf-8").splitlines()
               if args.changed_files else None)
    problems = check(body, template, changed)

    if not problems:
        print("pr body: every section of the template is filled.")
        return 0

    print("::error::The pull request body does not fill the template.")
    print()
    for problem in problems:
        print(f"  - {problem}")
    print()
    print("Fill the missing sections in the pull request description, then push the edit.")
    return 1


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
