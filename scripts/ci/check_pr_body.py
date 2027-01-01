#!/usr/bin/env python3
"""Fail a pull request whose body does not fill the template it was given.

The body is the only place a reviewer learns what changed, what it does not
cover, and what was actually run. An empty section, or an Infographic section
that says "tidak dibuat" instead of carrying a picture, pushes that work onto
whoever reads the pull request next. This check makes the template load-bearing:

  * the body is not empty and carries `## Infographic`;
  * the sections it does carry keep the template's order — the lead first, the picture last;
  * every section the body does carry holds text of its own — a missing
    optional section is fine, an empty one is not;
  * a table carries at least one row of real values: a header alone, rows of
    placeholders, and the template's own example row all say nothing;
  * `## Infographic` is present in every pull request and carries an image — a
    GitHub attachment or an image URL —
    because the picture is rendered to an attachment and never committed, and
    a URL that answers 404 is not a picture;
  * the body names the commit the picture was rendered for, and that commit is
    the head being pushed. The picture is one commit's evidence; a body that
    names another one is showing the wrong image, so this check fails and, being
    a required check, holds the merge until the body is re-rendered.

Usage:
    python scripts/ci/check_pr_body.py --body-file body.md
    python scripts/ci/check_pr_body.py --body-file body.md --template .github/PULL_REQUEST_TEMPLATE.md

Exit codes: 0 = the body fills the template, 1 = it does not.
"""

from __future__ import annotations

import argparse
import urllib.error
import urllib.request
import re
import sys
from pathlib import Path

REPO_ROOT = Path(__file__).resolve().parents[2]
DEFAULT_TEMPLATE = REPO_ROOT / ".github" / "PULL_REQUEST_TEMPLATE.md"

# The two sections every body carries: the plain-words lead first, the picture last. Everything else
# in the template is a catalogue the body picks from, so the order below is fixed but the presence of
# a section is not.
LEAD = "In plain words"
INFOGRAPHIC = "Infographic"
# The block of sections the template keeps only so an agent recognises them in an old pull request.
LEGACY_PREFIX = "Legacy sections"
# The picture under its older name: a body written against the previous template keeps it.
OLD_INFOGRAPHIC = "Infografis"

COMMENT = re.compile(r"<!--.*?-->", re.DOTALL)
HEADING = re.compile(r"^##\s+(.+?)\s*$", re.MULTILINE)
BOLD_LEAD = re.compile(r"^\*\*(.+?):\*\*", re.MULTILINE)
IMAGE = re.compile(r"!\[[^\]]*\]\((https?://[^)\s]+)\)")
IMAGE_URL = re.compile(r"\.(png|jpe?g|webp|gif)(\?|$)", re.IGNORECASE)
SHA_TOKEN = re.compile(r"\b[0-9a-f]{7,40}\b", re.IGNORECASE)
# The one line the picture cannot carry itself: which commit it is evidence for.
RENDERED_FOR = re.compile(r"digambar untuk head\s+`?([0-9a-f]{7,40})`?", re.IGNORECASE)
# A path a body names in a table. Only tables are read: prose refers to files it does not change.
PATH_TOKEN = re.compile(r"[A-Za-z0-9_.@/-]*[A-Za-z0-9_-]\.[A-Za-z0-9]{1,6}\b")

URL = re.compile(r"\.(png|jpe?g|webp|gif)(\?|$)", re.IGNORECASE)
SHA_TOKEN = re.compile(r"\b[0-9a-f]{7,40}\b", re.IGNORECASE)
# The one line the picture cannot carry itself: which commit it is evidence for.
RENDERED_FOR = re.compile(r"digambar untuk head\s+`?([0-9a-f]{7,40})`?", re.IGNORECASE)
# A path a body names in a table. Only tables are read: prose refers to files it does not change.
PATH_TOKEN = re.compile(r"[A-Za-z0-9_.@/-]*[A-Za-z0-9_-]\.[A-Za-z0-9]{1,6}\b")

# A change a reader can look at. Only these owe a screenshot inside the infographic; a test, script,
# doc or backend change still owes the picture, but its content is the change itself.
VISIBLE_SUFFIXES = (".tsx", ".jsx", ".css", ".scss", ".sass", ".less", ".html",
                    ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp")


def needs_picture(changed: list[str]) -> bool:
    """Whether this pull request changes something that can be looked at on a screen."""
    return any(path.strip().lower().endswith(VISIBLE_SUFFIXES) for path in changed if path.strip())
URL = re.compile(r"https?://\S+")
# GitHub serves an attachment to the browser that holds the session, so an unauthenticated HEAD
# answers 404 on a picture that is really there. Those are checked by shape, not by asking.
ATTACHMENT_HOSTS = ("github.com/user-attachments/", "private-user-images.githubusercontent.com/",
                    "objects.githubusercontent.com/")

# A body scales its detail to the change, so only the picture is demanded, plus the body being
# non-empty: a section that must always be there ends up filled with "tidak ada" on every pull
# request. Section names are not demanded either — a body written against the older template keeps
# its own names and still passes, because only the sections the template knows are ordered. A
# section that IS there is still checked for text, a table for data, and its place in the order.
REQUIRED_SECTIONS = frozenset({INFOGRAPHIC})

# The portraits of "Before and after": two columns, base and PR ini. They are optional — a change
# with no surface to show says so in one line — so a body that leaves them empty is not refused, and
# this table is skipped by the checks below.
PORTRAIT_HEADER = ("base", "this pr")

# A table is the one place a body states what changed per thing, before and after. A table with a
# header and no row, or rows whose cells are all a placeholder, says nothing and reads as filled.
TABLE_ROW = re.compile(r"^\s*\|(.+)\|\s*$")
TABLE_RULE = re.compile(r"^\s*\|[-: |]+\|\s*$")
PLACEHOLDER_CELL = frozenset({"", "-", "--", "—", "–", "n/a", "tidak ada", "tbd"})

# A section that only says it was skipped is not a filled section.
# "tidak ada" is not here on purpose: the template tells the author to write it in
# "Before and after" when the change has no surface to show.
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
    """The sections the template offers, in the order it offers them.

    The catalogue stops at the legacy block: those sections are named so an old pull request is
    recognised, not so a new body can use them.
    """
    text = COMMENT.sub("", template)
    sections: list[str] = []
    lead = BOLD_LEAD.search(text)
    if lead:
        sections.append(lead.group(1).strip())
    for match in HEADING.finditer(text):
        name = match.group(1).strip()
        if name.startswith(LEGACY_PREFIX):
            break
        sections.append(name)
    return sections


def body_sections(body: str) -> dict[str, str]:
    """The body's own sections, keyed by heading, in the order the body writes them.

    The bold lead is its own key, and it takes its place in that order like any other section: the
    template puts it first, so a body that writes it last is out of order.
    """
    text = COMMENT.sub("", body)
    blocks: list[tuple[int, str, str]] = []
    lead = BOLD_LEAD.search(text)
    if lead:
        after = text[lead.end():]
        stop = re.search(r"^##\s+", after, re.MULTILINE)
        blocks.append((lead.start(), lead.group(1).strip(),
                       (after[: stop.start()] if stop else after).strip()))
    marks = list(HEADING.finditer(text))
    for index, match in enumerate(marks):
        name = match.group(1).strip()
        if name.startswith(LEGACY_PREFIX):
            continue  # the legacy block is a note to the author, not a section of this body
        end = marks[index + 1].start() if index + 1 < len(marks) else len(text)
        blocks.append((match.start(), name, text[match.end():end].strip()))
    return {name: written for _, name, written in sorted(blocks)}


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


def render_head_problems(text: str, head: str) -> list[str]:
    """The picture is evidence for one commit, and the body says which one on the line under it."""
    if not head:
        return []
    head = head.strip().lower()
    named = [match.group(1).lower() for match in RENDERED_FOR.finditer(COMMENT.sub("", text))]
    if not named:
        return ["section Infographic does not say which commit the picture was drawn for: add the "
                f"line `digambar untuk head {head[:8]}` under it"]
    if any(len(token) >= 7 and head.startswith(token) for token in named):
        return []
    return [f"section Infographic says the picture was drawn for {named[0]}, not this head "
            f"({head[:8]}): draw it again for {head[:8]} and update that line"]


def dead_image_problems(text: str, timeout: int = 8) -> list[str]:
    """An image URL that answers 404 is not a picture: the reader gets a broken frame."""
    problems: list[str] = []
    for match in IMAGE.finditer(text):
        url = match.group(1)
        if any(host in url for host in ATTACHMENT_HOSTS):
            continue
        if not IMAGE_URL.search(url):
            continue
        request = urllib.request.Request(url, method="HEAD", headers={"User-Agent": "instinct-pr-body"})
        try:
            with urllib.request.urlopen(request, timeout=timeout) as response:
                status = response.status
        except urllib.error.HTTPError as error:
            status = error.code
        except (urllib.error.URLError, OSError):
            continue  # A network we cannot reach is not proof the picture is missing.
        if status in (404, 410):
            problems.append(f"section Infographic points at {url}, which answers {status}: paste the "
                            "attachment instead of a URL that is gone")
    return problems


def table_path_problems(sections: dict[str, str], changed: list[str]) -> list[str]:
    """A table that names a file this pull request does not change is describing some other change."""
    if not changed:
        return []
    known = [path.strip() for path in changed if path.strip()]
    problems: list[str] = []
    for name, text in sections.items():
        for line in text.splitlines():
            if not TABLE_ROW.match(line):
                continue
            for cell in line.split("|"):
                for token in PATH_TOKEN.findall(cell):
                    token = token.strip("`*_ ")
                    if "/" not in token and not token.startswith(("apps/", "scripts/", "docs/", "tests/")):
                        if not any(path.endswith("/" + token) or path == token for path in known):
                            problems.append(f"section {name} names {token}, which this pull request "
                                            "does not change")
                    elif not any(path == token or path.endswith("/" + token) for path in known):
                        problems.append(f"section {name} names {token}, which this pull request "
                                        "does not change")
    return sorted(set(problems))


def order_problems(present: list[str], wanted: list[str]) -> list[str]:
    """The sections a body carries, in the order the template asks for them.

    A body leaves out the optional sections that do not fit its change, so only the ones it does
    carry are compared: those have to appear in the template's order. The two fixed points stay —
    the plain-words lead first, the picture last.
    """
    expected = [name for name in wanted if name in present]
    for index, actual in enumerate(present):
        if actual != expected[index]:
            return [f"section {actual} is out of order: the template puts {expected[index]} here "
                    f"and {actual} after it"]
    return []


def check(body: str, template: str, head: str = "", changed: list[str] | None = None) -> list[str]:
    """Every problem with this body, as sentences a person can act on."""
    wanted = template_sections(template)
    if not wanted:
        return ["check_pr_body: the template names no sections; the template itself is broken"]

    found = body_sections(body)
    if INFOGRAPHIC not in found and OLD_INFOGRAPHIC in found:
        found[INFOGRAPHIC] = found.pop(OLD_INFOGRAPHIC)  # the same section, under its older name
    problems: list[str] = []
    if not found or is_empty(body):
        return ["the pull request body is empty: write what changed, and add the Infographic section"]
    for name in wanted:
        if name not in found:
            if name in REQUIRED_SECTIONS:
                problems.append(f"missing section: {name}")
            continue
        if name == INFOGRAPHIC:
            if not has_picture(found[name]):
                problems.append(
                    "section Infographic carries no picture: make a poster following "
                    "`docs/skills/pr-poster/SKILL.md`, upload it as an attachment in this body, "
                    "and put its image link in this section"
                )
            continue
        if is_empty(found[name]):
            problems.append(f"empty section: {name}")

    # The body's own order, against the template's. `found` keeps the order the body writes its
    # sections in, so this compares what the author wrote, not what the loop above asked for.
    present = [name for name in found if name in wanted]
    problems.extend(order_problems(present, wanted))

    problems.extend(table_problems(found, template_example_rows(template)))
    if INFOGRAPHIC in found:
        problems.extend(render_head_problems(found[INFOGRAPHIC], head))
        problems.extend(dead_image_problems(found[INFOGRAPHIC]))
    if changed is not None:
        problems.extend(table_path_problems(found, changed))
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
        if tuple(_cell(cell) for cell in header) == PORTRAIT_HEADER:
            continue  # the optional portraits, empty or filled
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
                        help="file listing the paths this pull request changes, one per line")
    parser.add_argument("--head-sha", default="",
                        help="the head commit this body is being pushed with; the body has to name it")
    args = parser.parse_args(argv)

    body = Path(args.body_file).read_text(encoding="utf-8-sig")
    template = Path(args.template).read_text(encoding="utf-8-sig")
    changed = (args.changed_files.read_text(encoding="utf-8-sig").splitlines()
               if args.changed_files else None)
    problems = check(body, template, args.head_sha, changed)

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
