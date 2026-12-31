#!/usr/bin/env python3
"""Render the one image every PR body carries: the PR as a picture, not as prose.

A pull request is read as a picture here (``docs/engineering/pr-body-standard.md``), and prose inside
the picture is the same wall of text the picture exists to replace. So every string in this schema is
a LABEL, never a sentence: six words at most, numbers where a number will do, and a fact that cannot
become a short label stays out of the image and lives in the PR body instead.

The shape is fixed: verdict first and largest, then APA YANG BERUBAH, KENA KE SIAPA, RISIKO as a
three-level meter, and BUKTI as a strip of numbers. A change that has a shape (a map, a dialog, a
panel) also gets SEBELUM / SESUDAH panels holding real crops of the app, because for those the
picture has to show the change, not describe it.

    python scripts/ci/pr_infographic.py --schema
    python scripts/ci/pr_infographic.py --facts pr-25.json --out pr-25.png

Needs Pillow (a core dependency, see ``pyproject.toml``) and one regular plus one bold font; DejaVu,
Liberation, Arial or Helvetica is found automatically, ``PR_INFOGRAPHIC_FONT_DIR`` overrides the
search. ``PR_INFOGRAPHIC_ACCENT`` sets the single accent colour, default blue.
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
PANEL = "#F1F1F1"
ACCENT = os.environ.get("PR_INFOGRAPHIC_ACCENT", "#0B57D0")

VERDICT_PREFIXES = ("MERGE", "JANGAN MERGE", "BUTUH")
RISK_LEVELS = ("rendah", "sedang", "tinggi")
MAX_LABEL_WORDS = 6
MAX_STRIP_WORDS = 4

META_SIZE = 20
LABEL_SIZE = 20
VERDICT_SIZE = 104
CHANGE_SIZE = 42
LINE_SIZE = 32
STRIP_SIZE = 30
PANEL_HEIGHT = 240
PANEL_GAP = 120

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
    "number": 25,
    "verdict": "MERGE",
    "changed": "worker peta ikut ter-emit",
    "affects": "pengguna Desktop yang buka peta",
    "risk": "rendah",
    "evidence": ["7 tes lulus", "0 gagal", "head 8811c2d"],
    "unproven": "",
}

_fonts: dict[tuple[int, bool], ImageFont.FreeTypeFont] = {}


def _font(size: int, *, bold: bool = False) -> ImageFont.FreeTypeFont:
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
    return ImageFont.load_default(size=size)


def _wrap(text: str, font: ImageFont.FreeTypeFont, width: int) -> list[str]:
    """Wrap on words while the measured line still fits; a word wider than the column is refused."""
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


def _label(facts: dict, key: str, *, most: int = MAX_LABEL_WORDS, required: bool = True) -> str:
    """A label from the facts: short, one line, never a sentence."""
    value = facts.get(key)
    if value is None or (isinstance(value, str) and not value.strip()):
        if required:
            raise SystemExit(f"pr_infographic: '{key}' is required")
        return ""
    if not isinstance(value, str):
        raise SystemExit(f"pr_infographic: '{key}' must be one short label")
    label = " ".join(value.split())
    words = len(label.split())
    if words > most:
        raise SystemExit(f"pr_infographic: '{key}' takes at most {most} words, got {words}: {label!r}")
    return label


def _panel(facts: dict, key: str) -> dict | None:
    """A SEBELUM / SESUDAH panel: one label, and a real crop of the app when there is one."""
    panel = facts.get(key)
    if panel is None:
        return None
    if not isinstance(panel, dict):
        raise SystemExit(f"pr_infographic: '{key}' must be an object with a label")
    label = _label(panel, "label")
    image = panel.get("image") or ""
    if image:
        path = Path(image)
        if not path.is_file():
            raise SystemExit(f"pr_infographic: '{key}.image' not found: {image}")
        return {"label": label, "image": path}
    return {"label": label, "image": None}


def check_facts(facts: dict) -> dict:
    if not isinstance(facts, dict):
        raise SystemExit("pr_infographic: the facts file must hold one JSON object")
    verdict = facts.get("verdict")
    if not isinstance(verdict, str) or not verdict.strip():
        raise SystemExit("pr_infographic: 'verdict' is required: MERGE, JANGAN MERGE, BUTUH ...")
    verdict = _verdict(verdict)
    risk = str(facts.get("risk", "")).strip().lower()
    if risk not in RISK_LEVELS:
        raise SystemExit(f"pr_infographic: 'risk' must be one of {RISK_LEVELS}")
    evidence = facts.get("evidence")
    if not isinstance(evidence, list) or not evidence:
        raise SystemExit("pr_infographic: 'evidence' needs 1-4 short numbers")
    if len(evidence) > 4:
        raise SystemExit("pr_infographic: 'evidence' takes at most 4 items")
    strip = [_label({"item": item}, "item", most=MAX_STRIP_WORDS) for item in evidence]
    return {
        "repo": str(facts.get("repo", "")).strip(),
        "number": str(facts.get("number", "")).strip(),
        "verdict": verdict,
        "changed": _label(facts, "changed"),
        "affects": _label(facts, "affects"),
        "risk": risk,
        "evidence": strip,
        "before": _panel(facts, "before"),
        "after": _panel(facts, "after"),
        "unproven": _label(facts, "unproven", required=False),
        "commit": str(facts.get("commit", "")).strip(),
    }


def _verdict(value: str) -> str:
    """One whole value, never two glued together: MERGE, JANGAN MERGE, or BUTUH <one thing>."""
    verdict = " ".join(value.split()).upper()
    if verdict in ("MERGE", "JANGAN MERGE"):
        return verdict
    words = verdict.split()
    if len(words) == 2 and words[0] == "BUTUH":
        return verdict
    raise SystemExit(
        "pr_infographic: 'verdict' is one value: MERGE, JANGAN MERGE, or BUTUH <one thing>; "
        f"got {verdict!r}"
    )


def _fit_verdict(verdict: str) -> ImageFont.FreeTypeFont:
    size = VERDICT_SIZE
    while size >= 44:
        font = _font(size, bold=True)
        if font.getlength(verdict) <= COLUMN:
            return font
        size -= 4
    raise SystemExit("pr_infographic: 'verdict' is too wide to stay on one line; shorten it")


def _marker(draw: ImageDraw.ImageDraw, x: int, y: int, size: int, kind: str) -> None:
    """A drawn cross (before) or check (after): the only shapes in the image."""
    if kind == "cross":
        draw.line([(x, y), (x + size, y + size)], fill=MUTED, width=4)
        draw.line([(x + size, y), (x, y + size)], fill=MUTED, width=4)
        return
    draw.line([(x, y + size * 0.6), (x + size * 0.38, y + size)], fill=INK, width=5)
    draw.line([(x + size * 0.38, y + size), (x + size, y)], fill=INK, width=5)


def _person(draw: ImageDraw.ImageDraw, x: int, y: int) -> None:
    draw.ellipse([x, y, x + 16, y + 16], outline=INK, width=3)
    draw.arc([x - 6, y + 18, x + 22, y + 46], start=200, end=340, fill=INK, width=3)


def _panel_image(source: Path, width: int, height: int) -> Image.Image:
    """The crop, centre-fitted to the panel: the app itself, never a drawing of it."""
    picture = Image.open(source).convert("RGB")
    scale = max(width / picture.width, height / picture.height)
    fitted = picture.resize((max(width, int(picture.width * scale)), max(height, int(picture.height * scale))),
                            Image.LANCZOS)
    left = (fitted.width - width) // 2
    top = (fitted.height - height) // 2
    return fitted.crop((left, top, left + width, top + height))


def _build(facts: dict) -> tuple[list[tuple], int]:
    """Every mark, in drawing order, with the height the image needs."""
    checked = check_facts(facts)
    ops: list[tuple] = []
    y = MARGIN
    meta = " · ".join(part for part in (checked["repo"], f"PR #{checked['number']}" if checked["number"] else "") if part)
    if meta:
        ops.append(("text", MARGIN, y, meta, _font(META_SIZE), MUTED))
        y += META_SIZE + 12
    if checked["unproven"]:
        ops.append(("text_right", WIDTH - MARGIN, y, checked["unproven"], _font(META_SIZE), MUTED))
    verdict_font = _fit_verdict(checked["verdict"])
    ops.append(("text", MARGIN, y, checked["verdict"], verdict_font, ACCENT))
    y += verdict_font.size + 26

    ops.append(("rule", MARGIN, y))
    y += 20
    ops.append(("text", MARGIN, y, "APA YANG BERUBAH", _font(LABEL_SIZE, bold=True), MUTED))
    y += LABEL_SIZE + 10
    for line in _wrap(checked["changed"], _font(CHANGE_SIZE, bold=True), COLUMN):
        ops.append(("text", MARGIN, y, line, _font(CHANGE_SIZE, bold=True), INK))
        y += CHANGE_SIZE + 8
    y += 18

    panels = [checked["before"], checked["after"]]
    if checked["before"] and checked["after"]:
        width = (COLUMN - PANEL_GAP) // 2
        top = y + LABEL_SIZE + 14
        for index, (panel, kind, x) in enumerate(zip(panels, ("cross", "check"), (MARGIN, MARGIN + width + PANEL_GAP))):
            ops.append(("marker", x, y, 18, kind))
            ops.append(("text", x + 26, y - 2, panel["label"], _font(LABEL_SIZE, bold=True), INK))
            ops.append(("panel", x, top, width, PANEL_HEIGHT, panel["image"]))
            if index == 0:
                arrow_y = top + PANEL_HEIGHT // 2
                ops.append(("arrow", x + width + 18, arrow_y, x + width + PANEL_GAP - 18, arrow_y))
        y = top + PANEL_HEIGHT + 30

    ops.append(("rule", MARGIN, y))
    y += 20
    ops.append(("text", MARGIN, y, "KENA KE SIAPA", _font(LABEL_SIZE, bold=True), MUTED))
    y += LABEL_SIZE + 10
    ops.append(("person", MARGIN, y + 2))
    for line in _wrap(checked["affects"], _font(LINE_SIZE), COLUMN - 34):
        ops.append(("text", MARGIN + 34, y, line, _font(LINE_SIZE), INK))
        y += LINE_SIZE + 8
    y += 22

    ops.append(("rule", MARGIN, y))
    y += 20
    ops.append(("text", MARGIN, y, "RISIKO", _font(LABEL_SIZE, bold=True), MUTED))
    y += LABEL_SIZE + 12
    cell = (COLUMN - 24) // 3
    for index, level in enumerate(RISK_LEVELS):
        x = MARGIN + index * (cell + 12)
        active = level == checked["risk"]
        ops.append(("cell", x, y, cell, 54, level, active))
    y += 54 + 24

    ops.append(("rule", MARGIN, y))
    y += 20
    ops.append(("text", MARGIN, y, "BUKTI", _font(LABEL_SIZE, bold=True), MUTED))
    y += LABEL_SIZE + 12
    ops.append(("text", MARGIN, y, " · ".join(checked["evidence"]), _font(STRIP_SIZE), INK))
    y += STRIP_SIZE + 26

    footer = " · ".join(part for part in (checked["repo"], f"commit {checked['commit']}" if checked["commit"] else "") if part)
    if footer:
        ops.append(("text", MARGIN, y, footer, _font(META_SIZE), MUTED))
        y += META_SIZE
    return ops, y + MARGIN // 2


def render(facts: dict) -> Image.Image:
    ops, height = _build(facts)
    image = Image.new("RGB", (WIDTH, height), PAPER)
    draw = ImageDraw.Draw(image)
    for op in ops:
        kind = op[0]
        if kind == "text":
            draw.text((op[1], op[2]), op[3], font=op[4], fill=op[5])
        elif kind == "text_right":
            draw.text((op[1] - _font(META_SIZE).getlength(op[3]), op[2]), op[3], font=op[4], fill=op[5])
        elif kind == "rule":
            draw.line([(op[1], op[2]), (WIDTH - MARGIN, op[2])], fill=RULE, width=1)
        elif kind == "marker":
            _marker(draw, op[1], op[2], op[3], op[4])
        elif kind == "person":
            _person(draw, op[1], op[2])
        elif kind == "arrow":
            draw.line([(op[1], op[2]), (op[3] - 12, op[4])], fill=INK, width=3)
            draw.polygon([(op[3], op[4]), (op[3] - 14, op[4] - 9), (op[3] - 14, op[4] + 9)], fill=INK)
        elif kind == "panel":
            x, y, width, panel_height, source = op[1], op[2], op[3], op[4], op[5]
            draw.rectangle([x, y, x + width, y + panel_height], outline=INK, width=2)
            if source:
                image.paste(_panel_image(source, width - 8, panel_height - 8), (x + 4, y + 4))
            else:
                draw.rectangle([x + 4, y + 4, x + width - 4, y + panel_height - 4], fill=PANEL)
                _marker(draw, x + width // 2 - 34, y + panel_height // 2 - 44, 68, "cross")
                # No real crop exists for this side, so the panel says so: a drawing must never pass
                # for a screenshot of the app.
                note = _font(18)
                caption = "digambar, bukan tangkapan layar"
                draw.text((x + (width - note.getlength(caption)) / 2, y + panel_height - 34), caption,
                          font=note, fill=MUTED)
        elif kind == "cell":
            x, y, width, height, level, active = op[1], op[2], op[3], op[4], op[5], op[6]
            if active:
                draw.rectangle([x, y, x + width, y + height], fill=ACCENT)
                fill = PAPER
            else:
                draw.rectangle([x, y, x + width, y + height], outline=RULE, width=2)
                fill = MUTED
            font = _font(26, bold=active)
            draw.text((x + (width - font.getlength(level)) / 2, y + (height - 30) / 2), level, font=font, fill=fill)
    return image


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Render a PR body infographic from short PR labels.")
    parser.add_argument("--facts", type=Path, help="JSON file with the PR labels")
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
