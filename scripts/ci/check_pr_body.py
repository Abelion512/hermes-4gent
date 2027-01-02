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
import codecs
import http.client
import re
import sys
import urllib.error
import urllib.request
from pathlib import Path
from urllib.parse import urlsplit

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
# The one line the picture cannot carry itself: which commit it is evidence for.
RENDERED_FOR = re.compile(r"digambar untuk head\s+`?([0-9a-f]{7,40})`?", re.IGNORECASE)
URL = re.compile(r"https?://\S+")
# A fence opens a Markdown code block; headings and tables inside it are sample text, not the body.
FENCE = re.compile(r"^[ \t]{0,3}(`{3,}|~{3,})(.*)$")
# Candidates in a table cell, split before any path shape is tested. A path token is validated by
# _path_token, never by a regex star that backtracks over a whole paragraph of cell text.
CELL_TOKEN = re.compile(r"[\s`*\[\]()<>,;:|]+|'|\"")
VERSION = re.compile(r"[vV]?\d+(?:\.\d+)+")
PATH_CHARS = frozenset("abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ0123456789/._@-")
MAX_IMAGE_CHECKS = 20

# A change a reader can look at. Only these owe a screenshot inside the infographic; a test, script,
# doc or backend change still owes the picture, but its content is the change itself.
VISIBLE_SUFFIXES = (".tsx", ".jsx", ".css", ".scss", ".sass", ".less", ".html",
                    ".svg", ".png", ".jpg", ".jpeg", ".gif", ".webp")


def needs_picture(changed: list[str]) -> bool:
    """Whether this pull request changes something that can be looked at on a screen."""
    return any(path.strip().lower().endswith(VISIBLE_SUFFIXES) for path in changed if path.strip())
# GitHub serves an attachment to the browser that holds the session, so an unauthenticated HEAD
# answers 404 on a picture that is really there. Those are checked by shape, not by asking.
ATTACHMENT_HOSTS = ("private-user-images.githubusercontent.com", "objects.githubusercontent.com")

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


def _mask_line(line: str) -> str:
    """Keep the line's length and newline, but hide its Markdown so it reads as prose, not structure."""
    body = line.rstrip("\r\n")
    return "x" * len(body) + line[len(body):]


def mask_code_fences(text: str) -> str:
    """A fenced code block holds sample Markdown, not sections or tables of this body.

    Each line of the block (delimiters included) becomes x's so the block still counts as text in
    its section while its `##` headings, `|` tables and images are not read as the body's own.
    A fence that is never closed follows Markdown's rule and hides the rest of the document.
    """
    out: list[str] = []
    opener: str | None = None
    for line in text.splitlines(keepends=True):
        bare = line.rstrip("\r\n")
        match = FENCE.match(bare)
        if opener is None:
            if match and not (match.group(1)[0] == "`" and "`" in match.group(2)):
                opener = match.group(1)
                out.append(_mask_line(line))
            else:
                out.append(line)
            continue
        if (match and match.group(1)[0] == opener[0] and len(match.group(1)) >= len(opener)
                and not match.group(2).strip()):
            opener = None
        out.append(_mask_line(line))
    return "".join(out)


def _parse_text(text: str) -> str:
    """What the checker reads: hidden HTML comments gone, fenced code masked to plain text."""
    return mask_code_fences(COMMENT.sub("", text))


def _is_attachment_url(url: str) -> bool:
    """Whether GitHub serves this picture only to a signed-in browser, so HEAD cannot prove it dead."""
    try:
        parts = urlsplit(url)
        host = (parts.hostname or "").lower()
        path = parts.path
    except ValueError:
        return False
    if host in ATTACHMENT_HOSTS:
        return True
    return host == "github.com" and path.startswith("/user-attachments/")


def read_text(path: Path) -> str:
    """Read a text file whatever byte order mark its editor wrote, never failing on bad bytes.

    Git and editors on Windows write UTF-8 with a BOM, PowerShell writes UTF-16, and a damaged
    byte in a pull request body must not stop the check with a traceback.
    """
    data = Path(path).read_bytes()
    if data.startswith((codecs.BOM_UTF32_LE, codecs.BOM_UTF32_BE)):
        return data.decode("utf-32", errors="replace")
    if data.startswith((codecs.BOM_UTF16_LE, codecs.BOM_UTF16_BE)):
        return data.decode("utf-16", errors="replace")
    if data.startswith(codecs.BOM_UTF8):
        return data.decode("utf-8-sig", errors="replace")
    return data.decode("utf-8", errors="replace")


def normalize_paths(paths: list[str]) -> list[str]:
    """The changed paths as repository paths: no BOM, no Windows separators, no leading ./."""
    normalized: list[str] = []
    for raw in paths:
        path = raw.strip().strip("\ufeff")
        if len(path) >= 2 and path[0] == path[-1] and path[0] in "\"'":
            path = path[1:-1].strip()
        path = path.replace("\\", "/")
        while path.startswith("./"):
            path = path[2:]
        if path:
            normalized.append(path)
    return normalized


def _path_token(candidate: str) -> str | None:
    """The candidate as a file path, or None when it is prose, a URL, a version or an abbreviation."""
    token = candidate.strip("`*\"' \t").replace("\\", "/").rstrip(".,;:!?")
    if not token or len(token) > 512 or "://" in token:
        return None
    if any(char not in PATH_CHARS for char in token):
        return None
    base, dot, extension = token.rpartition(".")
    if not dot or not base or not extension:
        return None
    if len(extension) > 8 or not extension.isalnum():
        return None
    if not (base[-1].isalnum() or base[-1] in "_-"):
        return None
    if VERSION.fullmatch(token):
        return None  # 1.2.3, v2.0.1: a release, not a file
    if len(base) == 1 and len(extension) == 1 and base.isalpha() and extension.isalpha():
        return None  # e.g, i.e: an abbreviation, not a file
    return token


def _cell_tokens(cell: str) -> list[str]:
    """Every path-shaped word in a table cell, with URLs removed before words are split."""
    tokens: list[str] = []
    for candidate in CELL_TOKEN.split(URL.sub(" ", cell)):
        token = _path_token(candidate)
        if token is not None:
            tokens.append(token)
    return tokens


def template_example_rows(template: str) -> set[tuple[str, ...]]:
    """The example rows the template prints for its author, normalised.

    A body that keeps one of these has a table that looks filled and says nothing: the row is the
    template's own illustration, not a fact about the change.
    """
    rows: set[tuple[str, ...]] = set()
    for line in _parse_text(template).splitlines():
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
    text = _parse_text(template)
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
    text = _parse_text(body)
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


def duplicate_section_problems(body: str) -> list[str]:
    """A heading written twice gives the body two answers to one question; name it once."""
    text = _parse_text(body)
    names: list[str] = []
    lead = BOLD_LEAD.search(text)
    if lead:
        names.append(lead.group(1).strip())
    for match in HEADING.finditer(text):
        name = match.group(1).strip()
        if not name.startswith(LEGACY_PREFIX):
            names.append(name)
    seen: set[str] = set()
    duplicates: list[str] = []
    for name in names:
        if name in seen and name not in duplicates:
            duplicates.append(name)
        seen.add(name)
    return [f"duplicate section: {name}" for name in duplicates]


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
    for match in IMAGE.finditer(_parse_text(text)):
        url = match.group(1)
        if _is_attachment_url(url) or IMAGE_URL.search(url):
            return True
    return False


def render_head_problems(text: str, head: str) -> list[str]:
    """The picture is evidence for one commit, and the body says which one on the line under it."""
    head = (head or "").strip().lower()
    if not head:
        return []
    named = [match.group(1).lower() for match in RENDERED_FOR.finditer(_parse_text(text))]
    if not named:
        return ["section Infographic does not say which commit the picture was drawn for: add the "
                f"line `digambar untuk head {head[:8]}` under it"]
    if any(len(token) >= 7 and head.startswith(token) for token in named):
        return []
    return [f"section Infographic says the picture was drawn for {named[0]}, not this head "
            f"({head[:8]}): draw it again for {head[:8]} and update that line"]


def dead_image_problems(text: str, timeout: int = 8) -> list[str]:
    """An image URL that answers 404 is not a picture: the reader gets a broken frame.

    Each distinct URL is asked once, at most MAX_IMAGE_CHECKS are asked, and a request that fails
    for any reason other than a 404/410 is not proof the picture is missing.
    """
    problems: list[str] = []
    seen: set[str] = set()
    checked = 0
    for match in IMAGE.finditer(_parse_text(text)):
        url = match.group(1)
        if url in seen:
            continue
        seen.add(url)
        if _is_attachment_url(url):
            continue
        if not IMAGE_URL.search(url):
            continue
        if checked >= MAX_IMAGE_CHECKS:
            continue
        checked += 1
        try:
            request = urllib.request.Request(url, method="HEAD",
                                             headers={"User-Agent": "instinct-pr-body"})
            with urllib.request.urlopen(request, timeout=timeout) as response:
                status = response.status
        except urllib.error.HTTPError as error:
            status = error.code
        except (urllib.error.URLError, OSError, ValueError, http.client.HTTPException):
            continue  # A URL we cannot request, or a network we cannot reach, proves nothing.
        if status in (404, 410):
            problems.append(f"section Infographic points at {url}, which answers {status}: paste the "
                            "attachment instead of a URL that is gone")
    return problems


def table_path_problems(sections: dict[str, str], changed: list[str]) -> list[str]:
    """A table that names a file this pull request does not change is describing some other change."""
    known = normalize_paths(changed)
    if not known:
        return []
    exact = set(known)
    basenames = {path.rsplit("/", 1)[-1] for path in known}
    suffixes: set[str] = set()
    for path in known:
        parts = path.split("/")
        for index in range(1, len(parts)):
            suffixes.add("/".join(parts[index:]))
    problems: set[str] = set()
    for name, text in sections.items():
        for line in text.splitlines():
            if not TABLE_ROW.match(line):
                continue
            for cell in line.split("|"):
                for token in _cell_tokens(cell):
                    if "/" in token:
                        found = token in exact or token in suffixes
                    else:
                        found = token in basenames or token in exact
                    if not found:
                        problems.add(f"section {name} names {token}, which this pull request "
                                     "does not change")
    return sorted(problems)


def order_problems(present: list[str], wanted: list[str]) -> list[str]:
    """The sections a body carries, in the order the template asks for them.

    A body leaves out the optional sections that do not fit its change, so only the ones it does
    carry are compared: those have to appear in the template's order. The two fixed points stay —
    the plain-words lead first, the picture last.
    """
    expected = [name for name in wanted if name in present]
    for index, actual in enumerate(present):
        if index >= len(expected) or actual != expected[index]:
            here = expected[index] if index < len(expected) else "no section"
            return [f"section {actual} is out of order: the template puts {here} here "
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
    if not found or is_empty(_parse_text(body)):
        return ["the pull request body is empty: write what changed, and add the Infographic section"]
    problems.extend(duplicate_section_problems(body))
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

    try:
        body = read_text(Path(args.body_file))
    except (OSError, ValueError) as error:
        print(f"::error::check_pr_body: cannot read --body-file {args.body_file}: {error}")
        return 1
    try:
        template = read_text(Path(args.template))
    except (OSError, ValueError) as error:
        print(f"::error::check_pr_body: cannot read --template {args.template}: {error}")
        return 1
    changed: list[str] | None = None
    if args.changed_files:
        try:
            changed = read_text(args.changed_files).splitlines()
        except (OSError, ValueError) as error:
            print(f"::error::check_pr_body: cannot read --changed-files {args.changed_files}: {error}")
            return 1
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
