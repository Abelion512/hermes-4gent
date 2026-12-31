#!/usr/bin/env python3
"""Render the one image every PR body carries: what changed, who it reaches, the risk, the verdict.

The reader merges on the picture, not on the prose (``docs/engineering/pr-body-standard.md``), so the
picture has to answer the whole PR on its own. This script turns the PR's own facts, passed as JSON,
into that picture the same way every time: black and white, one accent colour spent on the verdict
alone, verdict first and largest.

    python scripts/ci/pr_infographic.py --facts pr-79.json --out pr-79.png
    python scripts/ci/pr_infographic.py --schema        # the JSON shape, filled with an example

Facts, never guesses: every line in the image comes from the JSON, and nothing is invented to fill a
section. Needs Pillow (a core dependency, see ``pyproject.toml``) and one regular plus one bold font;
DejaVu, Liberation, Arial or Helvetica is found automatically, ``PR_INFOGRAPHIC_FONT_DIR`` overrides
the search.
"""

from __future__ import annotations

import argparse
import json
import os
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

WIDTH = 1200
MARGIN = 76
COLUMN = WIDTH - 2 * MARGIN
PAPER = "#FFFFFF"
INK = "#111111"
MUTED = "#6B6B6B"
RULE = "#D9D9D9"
# The one colour in the image, and it is spent on the verdict alone. PR_INFOGRAPHIC_ACCENT="#111111"
# turns it black without touching this file.
ACCENT = os.environ.get("PR_INFOGRAPHIC_ACCENT", "#0B57D0")

# The only verdict shapes the standard allows, so a reader never decodes a new phrasing per PR.
VERDICT_PREFIXES = ("MERGE", "JANGAN MERGE", "BUTUH")

# label, facts key, fewest items, most items
SECTIONS = (
    ("APA YANG BERUBAH", "changed", 1, 4),
    ("KENA KE SIAPA", "affects", 1, 3),
    ("RISIKO", "risk", 1, 3),
    ("BUKTI", "evidence", 1, 6),
)

BODY_SIZE = 31
BODY_LEADING = 15
LABEL_SIZE = 22
META_SIZE = 22
TITLE_SIZE = 30
VERDICT_SIZE = 104
WRAP = 38  # characters per line: the width a phone shows without zooming in
MAX_ITEM_LINES = 4

FONT_FILES = {
    True: ("DejaVuSans-Bold.ttf", "LiberationSans-Bold.ttf", "Arial Bold.ttf", "arialbd.ttf",
           "Helvetica-Bold.ttc"),
    False: ("DejaVuSans.ttf", "LiberationSans-Regular.ttf", "Arial.ttf", "arial.ttf", "Helvetica.ttc"),
}
FONT_DIRS = (
    "/usr/share/fonts/truetype/dejavu",
    "/usr/share/fonts/dejavu",
    "/usr/share/fonts/truetype/liberation",
    "/usr/share/fonts",
    "/System/Library/Fonts/Supplemental",
    "/System/Library/Fonts",
    "C:/Windows/Fonts",
)

SCHEMA = {
    "repo": "Abelion512/hermes-4gent",
    "number": 79,
    "title": "fix(ci): an empty base URL means the default",
    "verdict": "MERGE",
    "changed": ["Alamat penyedia model yang kosong tidak lagi mematikan perbaikan otomatis."],
    "affects": ["Pemilik repo yang menjalankan perbaikan otomatis di pull request."],
    "risk": ["Rendah. Satu berkas alat CI, kode aplikasi tidak tersentuh."],
    "evidence": ["Python tests 12/12 lulus", "Python lints lulus", "Repository guards lulus"],
    "commit": "c46584e",
}

_fonts: dict[tuple[int, bool], ImageFont.FreeTypeFont] = {}


def _font(size: int, *, bold: bool = False) -> ImageFont.FreeTypeFont:
    """The bold or regular face at this size, found once per size and reused."""
    key = (size, bold)
    if key not in _fonts:
        _fonts[key] = _load_font(size, bold)
    return _fonts[key]


def _load_font(size: int, bold: bool) -> ImageFont.FreeTypeFont:
    override = os.environ.get("PR_INFOGRAPHIC_FONT_DIR")
    dirs = (override, *FONT_DIRS) if override else FONT_DIRS
    for directory in dirs:
        for name in FONT_FILES[bold]:
            path = Path(directory) / name
            if path.is_file():
                return ImageFont.truetype(str(path), size)
    # Pillow's built-in face scales, so a machine without a system font still renders a readable
    # image instead of failing the PR over a missing typeface.
    return ImageFont.load_default(size=size)


def _text_lines(text: str, font: ImageFont.FreeTypeFont) -> list[str]:
    return _wrap_pixels(" ".join(text.split()), font, COLUMN) or [""]


def _wrap_pixels(text: str, font: ImageFont.FreeTypeFont, width: int) -> list[str]:
    """Wrap on words while the measured line still fits; a word wider than the column is refused.

    Counting characters is not enough: 38 characters of capitals are wider than 38 of lowercase, and
    a line that fits by count can still run off the right edge (caught in review on #80).
    """
    lines: list[str] = []
    line = ""
    for word in text.split():
        if font.getlength(word) > width:
            raise SystemExit(f"pr_infographic: a word is wider than the image: {word!r}")
        candidate = f"{line} {word}".strip()
        if font.getlength(candidate) <= width:
            line = candidate
            continue
        lines.append(line)
        line = word
    if line:
        lines.append(line)
    return lines


def _fit_verdict(verdict: str) -> ImageFont.FreeTypeFont:
    """The largest size at which the verdict fits on one line, or a refusal when none does."""
    size = VERDICT_SIZE
    while size >= 44:
        font = _font(size, bold=True)
        if font.getlength(verdict) <= COLUMN:
            return font
        size -= 4
    raise SystemExit("pr_infographic: 'verdict' is too wide to stay on one line; shorten it")


def _require_list(facts: dict, key: str, fewest: int, most: int, label: str) -> list[str]:
    items = facts.get(key)
    if not isinstance(items, list) or not items:
        raise SystemExit(f"pr_infographic: '{key}' needs {fewest}-{most} short lines ({label})")
    if len(items) > most:
        raise SystemExit(f"pr_infographic: '{key}' takes at most {most} lines, got {len(items)}")
    for item in items:
        if not isinstance(item, str) or not item.strip():
            raise SystemExit(f"pr_infographic: '{key}' holds a line that is not text")
        if len(_text_lines(item, _font(BODY_SIZE))) > MAX_ITEM_LINES:
            raise SystemExit(f"pr_infographic: '{key}' has a line too long for the image: {item!r}")
    return [item.strip() for item in items]


def check_facts(facts: dict) -> dict:
    """The facts the image is allowed to contain, or a refusal naming what is missing."""
    if not isinstance(facts, dict):
        raise SystemExit("pr_infographic: the facts file must hold one JSON object")
    verdict = facts.get("verdict")
    if not isinstance(verdict, str) or not verdict.strip():
        raise SystemExit("pr_infographic: 'verdict' is required, one line: MERGE, JANGAN MERGE, BUTUH ...")
    verdict = " ".join(verdict.split()).upper()
    if not verdict.startswith(VERDICT_PREFIXES):
        raise SystemExit(f"pr_infographic: 'verdict' must start with one of {VERDICT_PREFIXES}, got {verdict!r}")
    if len(_text_lines(verdict, _fit_verdict(verdict))) > 1:
        raise SystemExit("pr_infographic: 'verdict' must fit on one line; shorten it")
    checked = {"verdict": verdict}
    for label, key, fewest, most in SECTIONS:
        checked[key] = _require_list(facts, key, fewest, most, label)
    checked["title"] = " ".join(str(facts.get("title", "")).split())
    checked["repo"] = str(facts.get("repo", "")).strip()
    checked["commit"] = str(facts.get("commit", "")).strip()
    number = facts.get("number")
    checked["number"] = str(number).strip() if number is not None else ""
    return checked


def render(facts: dict) -> Image.Image:
    """Draw the whole image for these facts, top to bottom, on white."""
    checked = check_facts(facts)
    meta = " · ".join(part for part in (checked["repo"], f"PR #{checked['number']}" if checked["number"] else "") if part)
    title_lines = _text_lines(checked["title"], _font(TITLE_SIZE))[:3] if checked["title"] else []
    verdict_font = _fit_verdict(checked["verdict"])
    blocks: list[tuple[str, list[str]]] = []
    for label, key, _, _ in SECTIONS:
        lines: list[str] = []
        for item in checked[key]:
            lines.extend(_text_lines(item, _font(BODY_SIZE)))
        blocks.append((label, lines))

    height = MARGIN
    height += META_SIZE + 14 if meta else 0
    height += len(title_lines) * (TITLE_SIZE + 8) + 26
    height += verdict_font.size + 18
    for _, lines in blocks:
        height += 18 + LABEL_SIZE + 10 + len(lines) * (BODY_SIZE + BODY_LEADING) + 30
    height += 26 + META_SIZE + MARGIN // 2

    image = Image.new("RGB", (WIDTH, height), PAPER)
    draw = ImageDraw.Draw(image)
    y = MARGIN
    if meta:
        draw.text((MARGIN, y), meta, font=_font(META_SIZE), fill=MUTED)
        y += META_SIZE + 14
    for line in title_lines:
        draw.text((MARGIN, y), line, font=_font(TITLE_SIZE), fill=MUTED)
        y += TITLE_SIZE + 8
    y += 26
    draw.text((MARGIN, y), checked["verdict"], font=verdict_font, fill=ACCENT)
    y += verdict_font.size + 18
    for label, lines in blocks:
        draw.line([(MARGIN, y), (WIDTH - MARGIN, y)], fill=RULE, width=1)
        y += 18
        draw.text((MARGIN, y), label, font=_font(LABEL_SIZE, bold=True), fill=MUTED)
        y += LABEL_SIZE + 10
        for line in lines:
            draw.text((MARGIN, y), line, font=_font(BODY_SIZE), fill=INK)
            y += BODY_SIZE + BODY_LEADING
        y += 30
    footer = " · ".join(part for part in (checked["repo"], f"commit {checked['commit']}" if checked["commit"] else "") if part)
    if footer:
        draw.text((MARGIN, y - 4), footer, font=_font(META_SIZE), fill=MUTED)
    return image


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Render a PR body infographic from the PR's facts.")
    parser.add_argument("--facts", type=Path, help="JSON file with the PR facts")
    parser.add_argument("--out", type=Path, help="PNG file to write")
    parser.add_argument("--schema", action="store_true", help="print the JSON shape and exit")
    args = parser.parse_args(argv)
    if args.schema:
        print(json.dumps(SCHEMA, indent=2, ensure_ascii=False))
        return 0
    if not args.facts or not args.out:
        parser.error("--facts and --out are both required (or use --schema)")
    facts = json.loads(args.facts.read_text(encoding="utf-8-sig"))
    image = render(facts)
    args.out.parent.mkdir(parents=True, exist_ok=True)
    image.save(args.out, format="PNG")
    print(f"{args.out} {image.width}x{image.height}")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv[1:]))
