#!/usr/bin/env python3
"""Render the one image every PR body carries: the PR as a picture, not as prose.

The shape is copied from the picture the owner points at as the reference (the PR #25 render), with
three elements removed at his instruction: the giant verdict title, the ALL-CAPS section labels, and
the three-box risk meter. What is left, top to bottom:

    PR number  ->  verdict badge in the top-right corner, one line of title on the left
    ->  two panels side by side (cross on the left, check on the right, arrow between), holding a
        real crop when the PR has a surface, or the real value that changed when it has none
    ->  the risk meter: three boxes, the active one filled  ->  one line of evidence  ->  the commit SHA

Nothing else goes in the image. The sentences that explain the change belong in the PR body; a list
of points or a made-up flow diagram inside the image is prose the image exists to replace.

    python scripts/ci/pr_infographic.py --schema
    python scripts/ci/pr_infographic.py --facts pr-80.json --out pr-80.png

Needs Pillow (a core dependency, see ``pyproject.toml``) and the bundled Virgil face, so every
machine renders the same image. ``PR_INFOGRAPHIC_ACCENT`` sets the single accent colour, default blue.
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
MUTED = "#767676"
RULE = "#D9D9D9"
ACCENT = os.environ.get("PR_INFOGRAPHIC_ACCENT", "#0B57D0")

# Measured off the reference picture: docs/engineering/pr-infographic-reference.md.
PANEL_W = 464
PANEL_H = 214
PANEL_GAP = COLUMN - 2 * PANEL_W
RULE_GAP = 22

META_SIZE = 20
BADGE_SIZE = 22
CHANGED_SIZE = 34
LABEL_SIZE = 20
EVIDENCE_SIZE = 22
FOOTER_SIZE = 19
METER_HEIGHT = 46
METER_GAP = 12
METER_SIZE = 22
METER_LABEL_SIZE = 18

VERDICTS = ("MERGE", "JANGAN MERGE")
RISK_LEVELS = ("rendah", "sedang", "tinggi")
MAX_LABEL_WORDS = 6
MAX_CHANGED_WORDS = 8
MAX_VALUE_WORDS = 5
MAX_VALUE_TOTAL_CHARS = 64
VALUE_SIZE = 30

# Fields the body owns. Accepting one of these would put the explanation back inside the image.
BODY_ONLY_KEYS = ("summary", "points", "findings", "before_merge", "flow", "diagram", "impact")

# Fields the picture does not carry. The PR lives in its repo, so the repo name repeats what the
# reader already knows; a 0-5 score is a number with nothing behind it in the image. Refusing both
# keeps them from creeping back in.
DROPPED_KEYS = ("repo", "score")

VIRGIL = Path(__file__).with_name("assets") / "Virgil.ttf"

SCHEMA = {
    "number": 25,
    "verdict": "MERGE",
    "changed": "worker peta ikut ter-emit",
    "risk": "rendah",
    "evidence": "7 tes lulus · 0 gagal · head 8811c2d",
    "before": {"label": "peta kosong", "image": "docs/engineering/assets/pr-infographic-example.png"},
    "after": {"label": "peta tergambar", "image": "docs/engineering/assets/pr-infographic-example.png"},
    "commit": "8811c2d",
}

_fonts: dict[tuple[int, bool], ImageFont.FreeTypeFont] = {}


def _font(size: int, *, bold: bool = False) -> ImageFont.FreeTypeFont:
    """Virgil, the Excalidraw handwriting face shipped with the script: one face, sizes for hierarchy.

    Not a system font: a machine without DejaVu or Arial would otherwise render a different image
    than the one the owner approved.
    """
    key = (size, bold)
    if key not in _fonts:
        if not VIRGIL.is_file():
            raise SystemExit(f"pr_infographic: the bundled font is missing: {VIRGIL}")
        _fonts[key] = ImageFont.truetype(str(VIRGIL), size)
    return _fonts[key]


def _one_line(value: object, key: str, *, most: int) -> str:
    if not isinstance(value, str) or not value.strip():
        raise SystemExit(f"pr_infographic: '{key}' is required")
    text = " ".join(value.split())
    if len(text.split()) > most:
        raise SystemExit(f"pr_infographic: '{key}' takes at most {most} words: {text!r}")
    return text


def _wrap(text: str, font: ImageFont.FreeTypeFont, width: int) -> list[str]:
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


def _panel(facts: dict, key: str) -> dict | None:
    """One side of the before/after pair: a real crop, or the value that changed when there is no screen."""
    panel = facts.get(key)
    if panel is None:
        return None
    if not isinstance(panel, dict):
        raise SystemExit(f"pr_infographic: '{key}' must be an object with a label and an image or a value")
    label = _one_line(panel.get("label"), f"{key}.label", most=MAX_LABEL_WORDS)
    image = panel.get("image")
    value = panel.get("value")
    if bool(image) == bool(value):
        raise SystemExit(f"pr_infographic: '{key}' carries exactly one of image (a real crop) or value "
                         "(the real value that changed), never both and never neither")
    if value:
        return {"label": label, "image": None, "value": _one_line(value, f"{key}.value", most=MAX_VALUE_WORDS),
                "crop": None}
    path = Path(str(image))
    if not path.is_file():
        raise SystemExit(f"pr_infographic: '{key}.image' not found: {image}")
    box = panel.get("crop")
    if box is not None:
        if (not isinstance(box, list) or len(box) != 4
                or not all(isinstance(value, int) and not isinstance(value, bool) for value in box)
                or box[2] <= box[0] or box[3] <= box[1]):
            raise SystemExit(f"pr_infographic: '{key}.crop' is four whole numbers [x0, y0, x1, y1] "
                             "inside the source picture")
        box = tuple(box)
    return {"label": label, "image": path, "value": "", "crop": box}


def check_facts(facts: dict) -> dict:
    """Reject a fact file that would render a plausible but wrong image."""
    if not isinstance(facts, dict):
        raise SystemExit("pr_infographic: the facts file must hold one JSON object")
    for key in BODY_ONLY_KEYS:
        if key in facts:
            raise SystemExit(f"pr_infographic: '{key}' belongs in the PR body, not in the image")
    for key in DROPPED_KEYS:
        if key in facts:
            raise SystemExit(f"pr_infographic: '{key}' is not in the image: the PR lives in its repo, and "
                             "the verdict is a decision, not a score")

    verdict = " ".join(str(facts.get("verdict", "")).split()).upper()
    if verdict not in VERDICTS:
        raise SystemExit(f"pr_infographic: 'verdict' is exactly one of {VERDICTS}; there is no third value")

    risk = " ".join(str(facts.get("risk", "")).split()).lower()
    if risk not in RISK_LEVELS:
        raise SystemExit(f"pr_infographic: 'risk' is one of {RISK_LEVELS}; the meter reads it, the "
                         "body does not repeat it")

    before = _panel(facts, "before")
    after = _panel(facts, "after")
    if (before is None) != (after is None):
        raise SystemExit("pr_infographic: 'before' and 'after' come together, or not at all")
    if before and after and bool(before["image"]) != bool(after["image"]):
        raise SystemExit("pr_infographic: both panels are crops, or both are values")
    if (before and after and not before["image"]
            and len(before["value"] or "") + len(after["value"] or "") > MAX_VALUE_TOTAL_CHARS):
        raise SystemExit(f"pr_infographic: the two panel values together take at most {MAX_VALUE_TOTAL_CHARS} "
                         "characters, so each one still reads at a glance")

    return {
        "number": str(facts.get("number", "")).strip(),
        "verdict": verdict,
        "changed": _one_line(facts.get("changed"), "changed", most=MAX_CHANGED_WORDS),
        "risk": risk,
        "evidence": _one_line(facts.get("evidence"), "evidence", most=12),
        "before": before,
        "after": after,
        "commit": str(facts.get("commit", "")).strip(),
    }


def _crop(source: Path, width: int, height: int, box: tuple[int, int, int, int] | None = None) -> Image.Image:
    """The crop, centre-fitted to the frame: the app itself, never a drawing of it.

    ``box`` picks the part of the source that matters (the row of cards, not the whole phone screen);
    it is still the real picture, only framed.
    """
    picture = Image.open(source).convert("RGB")
    if box:
        picture = picture.crop(box)
    scale = max(width / picture.width, height / picture.height)
    fitted = picture.resize((max(width, int(picture.width * scale)), max(height, int(picture.height * scale))),
                            Image.LANCZOS)
    left = (fitted.width - width) // 2
    top = (fitted.height - height) // 2
    return fitted.crop((left, top, left + width, top + height))


def _mark(draw: ImageDraw.ImageDraw, x: int, y: int, size: int, kind: str) -> None:
    """The cross over the before crop and the check over the after crop, as in the reference."""
    if kind == "cross":
        draw.line([(x, y), (x + size, y + size)], fill=MUTED, width=4)
        draw.line([(x + size, y), (x, y + size)], fill=MUTED, width=4)
        return
    draw.line([(x, y + size * 0.6), (x + size * 0.38, y + size)], fill=INK, width=5)
    draw.line([(x + size * 0.38, y + size), (x + size, y)], fill=INK, width=5)


def _value(draw: ImageDraw.ImageDraw, x: int, top: int, width: int, height: int, value: str) -> None:
    """The real value that changed, set large in the panel: for a change with no screen to crop."""
    size = VALUE_SIZE
    while size > 16:
        font = _font(size, bold=True)
        if max((font.getlength(line) for line in _wrap(value, font, width - 48)), default=0) <= width - 48:
            break
        size -= 2
    font = _font(size, bold=True)
    lines = _wrap(value, font, width - 48)
    line_height = size + 8
    start = top + (height - line_height * len(lines)) / 2
    for index, line in enumerate(lines):
        draw.text((x + (width - font.getlength(line)) / 2, start + index * line_height), line, font=font, fill=INK)


def _draw_text(draw: ImageDraw.ImageDraw, image: Image.Image, op: tuple) -> None:
    draw.text((op[1], op[2]), op[3], font=op[4], fill=op[5])


def _draw_rule(draw: ImageDraw.ImageDraw, image: Image.Image, op: tuple) -> None:
    draw.line([(MARGIN, op[1]), (WIDTH - MARGIN, op[1])], fill=RULE, width=1)


def _draw_badge(draw: ImageDraw.ImageDraw, image: Image.Image, op: tuple) -> None:
    _, x, top, text, width, height_px, font = op
    draw.rounded_rectangle([x, top, x + width, top + height_px], radius=9, fill=ACCENT)
    draw.text((x + 26, top + (height_px - font.size) / 2 - 4), text, font=font, fill=PAPER)


def _draw_meter(draw: ImageDraw.ImageDraw, image: Image.Image, op: tuple) -> None:
    _, x, top, width, height_px, level, active = op
    font = _font(METER_SIZE, bold=True)
    if active:
        draw.rounded_rectangle([x, top, x + width, top + height_px], radius=8, fill=ACCENT)
        fill = PAPER
    else:
        draw.rounded_rectangle([x, top, x + width, top + height_px], radius=8, outline=RULE, width=2)
        fill = MUTED
    draw.text((x + (width - font.getlength(level)) / 2, top + (height_px - font.size) / 2 - 4),
              level, font=font, fill=fill)


def _draw_mark(draw: ImageDraw.ImageDraw, image: Image.Image, op: tuple) -> None:
    _mark(draw, op[1], op[2], op[3], op[4])


def _draw_panel(draw: ImageDraw.ImageDraw, image: Image.Image, op: tuple) -> None:
    _, x, top, width, height_px, panel = op
    draw.rectangle([x, top, x + width - 1, top + height_px - 1], fill=PAPER, outline=INK, width=2)
    if panel["image"]:
        image.paste(_crop(panel["image"], width - 8, height_px - 8, panel["crop"]), (x + 4, top + 4))
    else:
        _value(draw, x, top, width, height_px, panel["value"])


def _draw_arrow(draw: ImageDraw.ImageDraw, image: Image.Image, op: tuple) -> None:
    _, x1, mid_y, x2, _ = op
    draw.line([(x1, mid_y), (x2 - 12, mid_y)], fill=INK, width=3)
    draw.polygon([(x2, mid_y), (x2 - 16, mid_y - 8), (x2 - 16, mid_y + 8)], fill=INK)


_OP_DRAWERS = {
    "text": _draw_text,
    "rule": _draw_rule,
    "badge": _draw_badge,
    "meter": _draw_meter,
    "mark": _draw_mark,
    "panel": _draw_panel,
    "arrow": _draw_arrow,
}


def render(facts: dict) -> Image.Image:
    checked = check_facts(facts)

    # Pass one: lay out, collecting what to draw and how tall the sheet ends up.
    ops: list[tuple] = []
    y = MARGIN

    badge_font = _font(BADGE_SIZE, bold=True)
    badge_text = checked["verdict"]
    badge_w = badge_font.getlength(badge_text) + 52
    ops.append(("badge", WIDTH - MARGIN - badge_w, y, badge_text, badge_w, 40, badge_font))
    if checked["number"]:
        ops.append(("text", MARGIN, y + 10, f"PR #{checked['number']}", _font(META_SIZE), MUTED))
    y += 40 + 30

    for line in _wrap(checked["changed"], _font(CHANGED_SIZE, bold=True), COLUMN):
        ops.append(("text", MARGIN, y, line, _font(CHANGED_SIZE, bold=True), INK))
        y += CHANGED_SIZE + 10
    y += 18
    ops.append(("rule", y))
    y += RULE_GAP

    if checked["before"] and checked["after"]:
        label_y = y
        ops.append(("mark", MARGIN, label_y + 2, 20, "cross"))
        ops.append(("text", MARGIN + 30, label_y - 2, checked["before"]["label"], _font(LABEL_SIZE, bold=True), INK))
        right_x = MARGIN + PANEL_W + PANEL_GAP
        ops.append(("mark", right_x, label_y + 2, 20, "check"))
        ops.append(("text", right_x + 30, label_y - 2, checked["after"]["label"],
                    _font(LABEL_SIZE, bold=True), INK))
        y += LABEL_SIZE + 18
        ops.append(("panel", MARGIN, y, PANEL_W, PANEL_H, checked["before"]))
        ops.append(("panel", right_x, y, PANEL_W, PANEL_H, checked["after"]))
        mid = y + PANEL_H // 2
        ops.append(("arrow", MARGIN + PANEL_W + 18, mid, right_x - 18, mid))
        y += PANEL_H + RULE_GAP
        ops.append(("rule", y))
        y += RULE_GAP

    ops.append(("text", MARGIN, y, "risiko", _font(METER_LABEL_SIZE), MUTED))
    y += METER_LABEL_SIZE + 10
    meter_w = (COLUMN - 2 * METER_GAP) // 3
    for index, level in enumerate(RISK_LEVELS):
        ops.append(("meter", MARGIN + index * (meter_w + METER_GAP), y, meter_w, METER_HEIGHT, level,
                    level == checked["risk"]))
    y += METER_HEIGHT + RULE_GAP
    ops.append(("rule", y))
    y += RULE_GAP

    ops.append(("text", MARGIN, y, checked["evidence"], _font(EVIDENCE_SIZE), INK))
    y += EVIDENCE_SIZE + 26

    if checked["commit"]:
        ops.append(("text", MARGIN, y, checked["commit"], _font(FOOTER_SIZE), MUTED))
        y += FOOTER_SIZE

    height = y + MARGIN // 2
    image = Image.new("RGB", (WIDTH, height), PAPER)
    draw = ImageDraw.Draw(image)

    for op in ops:
        _OP_DRAWERS[op[0]](draw, image, op)
    return image


def main(argv: list[str]) -> int:
    parser = argparse.ArgumentParser(description="Render a PR body infographic from the PR's own facts.")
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
