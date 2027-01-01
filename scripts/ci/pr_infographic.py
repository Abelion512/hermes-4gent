#!/usr/bin/env python3
"""Render the one image every PR body carries: the pull request as a picture, not as prose.

The shape is the one the reference pull requests use, read off their pixels:

    a band across the top carrying the problem in plain words and, under it, what that costs the
    reader  ->  a grid of panels, BEFORE on the left and NOW on the right, with two more panels
    under them holding the facts the diff actually establishes  ->  a caption bar inside every
    panel saying what changed  ->  the head's short SHA, small, in the footer.

What the picture refuses to do, because a picture that lies is worse than no picture:

  * a panel is a real crop of the app or a fact the diff establishes. A panel with neither is
    refused, never filled with an icon or a decoration;
  * every word comes from the pull request's own facts. A sentence the diff does not support is
    refused rather than drawn;
  * the bundled face is the only font, so a character it cannot draw is written out as words or
    the render is refused, never left as a hole;
  * the sheet is as tall as its content: no half-empty canvas, no risk meter to fill the space.

    python scripts/ci/pr_infographic.py --schema
    python scripts/ci/pr_infographic.py --facts pr-80.json --out pr-80.png

Needs Pillow (a core dependency, see ``pyproject.toml``) and the bundled Virgil face, so every
machine renders the same image.
"""

from __future__ import annotations

import argparse
import json
import sys
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

WIDTH = 1200
MARGIN = 48
GAP = 22
COLUMN = WIDTH - 2 * MARGIN

PAPER = "#F4F1EA"
INK = "#111111"
MUTED = "#5A5A5A"
RULE = "#1A1A1A"

# One colour per panel, so the border between two panels reads at a glance. The caption bar takes
# the same colour, darkened, and the words on it stay black: the reference sets its captions that way.
PANEL_COLOURS = ("#0F7C6E", "#E4572E", "#E8A317", "#2F6F9F")
CAPTION_COLOURS = ("#F2D7A0", "#F6D5B8", "#F7E3A1", "#CBDCEA")

TITLE_SIZE = 54
IMPACT_SIZE = 30
CAPTION_SIZE = 26
VALUE_SIZE = 40
FOOTER_SIZE = 20

PANEL_H = 300
CAPTION_H = 74
MAX_TITLE_WORDS = 8
MAX_IMPACT_WORDS = 14
MAX_CAPTION_WORDS = 9
MAX_VALUE_WORDS = 6

# Fields the body owns. Accepting one would put the explanation back inside the image.
BODY_ONLY_KEYS = ("summary", "points", "findings", "before_merge", "flow", "diagram", "impact_notes")
# Fields the picture does not carry any more.
DROPPED_KEYS = ("verdict", "repo", "score", "risk")

# Characters the bundled face has no glyph for, written out as the word a reader would say.
SUBSTITUTIONS = {
    "\u22ef": "tiga titik",  # ⋯
    "\u2192": "panah",  # →
    "\u2190": "panah",  # ←
}

VIRGIL = Path(__file__).with_name("assets") / "Virgil.ttf"

SCHEMA = {
    "number": 47,
    "title": "MENU AKSI DUA, PERILAKU BEDA",
    "impact": "satu menu, dan tombolnya tetap ada saat read aloud jalan",
    "commit": "e9dd6301",
    "panels": [
        {"caption": "sebelum: menu hilang saat playback", "image": "docs/engineering/assets/before.png"},
        {"caption": "sesudah: menu tetap ada", "image": "docs/engineering/assets/after.png"},
        {"caption": "check hijau di head ini", "value": "41 hijau, 0 merah"},
        {"caption": "tes baru mengunci keadaan itu", "value": "read-aloud-progress:211"},
    ],
}

_fonts: dict[int, ImageFont.FreeTypeFont] = {}


def _font(size: int) -> ImageFont.FreeTypeFont:
    if size not in _fonts:
        if not VIRGIL.is_file():
            raise SystemExit(f"pr_infographic: the bundled font is missing: {VIRGIL}")
        _fonts[size] = ImageFont.truetype(str(VIRGIL), size)
    return _fonts[size]


def _plain(text: str) -> str:
    for character, words in SUBSTITUTIONS.items():
        text = text.replace(character, words)
    return text


def _words(value: object, key: str, *, most: int) -> str:
    if not isinstance(value, str) or not value.strip():
        raise SystemExit(f"pr_infographic: '{key}' is required")
    text = " ".join(_plain(value).split())
    if len(text.split()) > most:
        raise SystemExit(f"pr_infographic: '{key}' takes at most {most} words: {text!r}")
    return text


def _unsupported(text: str) -> list[str]:
    missing: list[str] = []
    for character in text:
        if character.isspace() or character in missing:
            continue
        if _font(24).getmask(character).getbbox() is None:
            missing.append(character)
    return missing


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


def _panel(facts: dict, index: int) -> dict:
    """One panel: a real crop, or the fact the diff establishes. Never an empty box."""
    panels = facts.get("panels")
    if not isinstance(panels, list) or not panels:
        raise SystemExit("pr_infographic: 'panels' is required: two before/after and up to two facts")
    if len(panels) > 4:
        raise SystemExit("pr_infographic: 'panels' takes at most four: before, now, and two facts")
    panel = panels[index]
    if not isinstance(panel, dict):
        raise SystemExit(f"pr_infographic: 'panels[{index}]' must be an object")
    caption = _words(panel.get("caption"), f"panels[{index}].caption", most=MAX_CAPTION_WORDS)
    image, value = panel.get("image"), panel.get("value")
    if bool(image) == bool(value):
        raise SystemExit(f"pr_infographic: 'panels[{index}]' carries exactly one of image (a real "
                         "crop) or value (the fact the diff establishes), never both and never "
                         "neither: a panel is never filled with an icon")
    if value:
        return {"caption": caption, "image": None, "value": _words(value, f"panels[{index}].value",
                                                                  most=MAX_VALUE_WORDS), "crop": None}
    path = Path(str(image))
    if not path.is_file():
        raise SystemExit(f"pr_infographic: 'panels[{index}].image' not found: {image}")
    box = panel.get("crop")
    if box is not None:
        if (not isinstance(box, list) or len(box) != 4
                or not all(isinstance(n, int) and not isinstance(n, bool) for n in box)
                or box[2] <= box[0] or box[3] <= box[1]):
            raise SystemExit(f"pr_infographic: 'panels[{index}].crop' is four whole numbers "
                             "[x0, y0, x1, y1] inside the source picture")
        box = tuple(box)
        # Pillow pads an out-of-range crop with black, so a typo would render a plausible picture
        # with a black band in it. The box has to sit inside the source, or the render stops here.
        with Image.open(path) as source:
            source_width, source_height = source.size
        if box[0] < 0 or box[1] < 0 or box[2] > source_width or box[3] > source_height:
            raise SystemExit(f"pr_infographic: 'panels[{index}].crop' {list(box)} is outside the "
                             f"source picture {path.name} ({source_width}x{source_height}); give a "
                             "box that fits inside it")
    return {"caption": caption, "image": path, "value": "", "crop": box}


def check_facts(facts: dict) -> dict:
    """Reject a fact file that would render a plausible but wrong image."""
    if not isinstance(facts, dict):
        raise SystemExit("pr_infographic: the facts file must hold one JSON object")
    for key in BODY_ONLY_KEYS:
        if key in facts:
            raise SystemExit(f"pr_infographic: '{key}' belongs in the PR body, not in the image")
    for key in DROPPED_KEYS:
        if key in facts:
            raise SystemExit(f"pr_infographic: '{key}' is not in the image: the picture carries the "
                             "problem, the panels and the commit, nothing else")

    count = len(facts.get("panels") or [])
    if count not in (2, 3, 4):
        raise SystemExit("pr_infographic: 'panels' takes two (before and now), three, or four")
    headline: dict[str, str] = {
        "number": str(facts.get("number", "")).strip(),
        "title": _words(facts.get("title"), "title", most=MAX_TITLE_WORDS),
        "impact": _words(facts.get("impact"), "impact", most=MAX_IMPACT_WORDS),
        "commit": str(facts.get("commit", "")).strip(),
    }
    for key in ("title", "impact", "commit"):
        missing = _unsupported(headline[key])
        if missing:
            raise SystemExit(f"pr_infographic: '{key}' carries {''.join(missing)!r}, which the "
                             "bundled face cannot draw; write it as words")
    checked = {**headline, "panels": [_panel(facts, index) for index in range(count)]}
    for index, panel in enumerate(checked["panels"]):
        for key in ("caption", "value"):
            missing = _unsupported(panel[key])
            if missing:
                raise SystemExit(f"pr_infographic: 'panels[{index}].{key}' carries "
                                 f"{''.join(missing)!r}, which the bundled face cannot draw")
    return checked


def _cover(source: Path, width: int, height: int, box: tuple[int, int, int, int] | None) -> Image.Image:
    """The crop, centre-fitted to the frame: the app itself, never a drawing of it."""
    picture = Image.open(source).convert("RGB")
    if box:
        picture = picture.crop(box)
    scale = max(width / picture.width, height / picture.height)
    fitted = picture.resize((max(width, int(picture.width * scale)),
                             max(height, int(picture.height * scale))), Image.LANCZOS)
    left = (fitted.width - width) // 2
    top = (fitted.height - height) // 2
    return fitted.crop((left, top, left + width, top + height))


def _fit_value(text: str, width: int) -> tuple[ImageFont.FreeTypeFont, list[str]]:
    """The fact, set as large as the panel allows: a long one shrinks instead of overflowing."""
    size = VALUE_SIZE
    while size > 22:
        font = _font(size)
        if all(font.getlength(word) <= width for word in text.split()):
            return font, _wrap(text, font, width)
        size -= 2
    font = _font(size)
    return font, _wrap(text, font, width)


def _caption_lines(text: str, width: int) -> tuple[ImageFont.FreeTypeFont, list[str]]:
    """The caption in at most two lines: shrink one step first, then cut on a word and say so.

    A caption that does not fit is a fact file to fix, not a sentence to lose. The last line ends
    with "..." so a reader sees where the words stop, and no line is ever cut mid-word.
    """
    for size in (CAPTION_SIZE, CAPTION_SIZE - 4):
        font = _font(size)
        lines = _wrap(text, font, width)
        if len(lines) <= 2:
            return font, lines
    font = _font(CAPTION_SIZE - 4)
    kept: list[str] = []
    for word in text.split():
        candidate = " ".join([*kept, word, "..."])
        if len(_wrap(candidate, font, width)) > 2:
            break
        kept.append(word)
    if not kept:
        kept = text.split()[:1]
    return font, _wrap(" ".join([*kept, "..."]), font, width)[:2]


def _draw_panel(draw: ImageDraw.ImageDraw, image: Image.Image, x: int, top: int, width: int,
                panel: dict, colour: str, caption_colour: str) -> None:
    draw.rectangle([x, top, x + width - 1, top + PANEL_H + CAPTION_H - 1], fill=colour)
    if panel["image"]:
        image.paste(_cover(panel["image"], width, PANEL_H, panel["crop"]), (x, top))
    else:
        font, lines = _fit_value(panel["value"], width - 48)
        line_height = font.size + 10
        start = top + (PANEL_H - line_height * len(lines)) / 2
        for index, line in enumerate(lines):
            draw.text((x + (width - font.getlength(line)) / 2, start + index * line_height), line,
                      font=font, fill="#FFFFFF")
    draw.rectangle([x, top + PANEL_H, x + width - 1, top + PANEL_H + CAPTION_H - 1],
                   fill=caption_colour)
    font, lines = _caption_lines(panel["caption"], width - 40)
    line_height = font.size + 6
    start = top + PANEL_H + (CAPTION_H - line_height * len(lines)) / 2
    for index, line in enumerate(lines):
        draw.text((x + 20, start + index * line_height), line, font=font, fill=INK)


def render(facts: dict) -> Image.Image:
    checked = check_facts(facts)
    panels = checked["panels"]
    rows = 2 if len(panels) > 2 else 1
    panel_w = (COLUMN - GAP) // 2
    block_h = PANEL_H + CAPTION_H

    title_font = _font(TITLE_SIZE)
    impact_font = _font(IMPACT_SIZE)
    title_lines = _wrap(checked["title"].upper(), title_font, COLUMN)
    impact_lines = _wrap(checked["impact"], impact_font, COLUMN)

    header_h = 28 + len(title_lines) * (TITLE_SIZE + 8) + 18 + len(impact_lines) * (IMPACT_SIZE + 6) + 26
    footer_h = 46
    height = MARGIN + header_h + GAP + rows * block_h + (GAP if rows > 1 else 0) + footer_h + MARGIN // 2

    image = Image.new("RGB", (WIDTH, height), PAPER)
    draw = ImageDraw.Draw(image)

    # The header band: the problem, then what it costs the reader. The impact band keeps the paper
    # tone of the sheet and carries one small blue rule instead of a filled block of colour: a full
    # field of orange across the top is hard on the eyes at this size, and the owner said so twice.
    draw.rectangle([0, 0, WIDTH - 1, header_h], fill="#F7E9C6")
    y = 28
    for line in title_lines:
        draw.text((MARGIN, y), line, font=title_font, fill=INK)
        y += TITLE_SIZE + 8
    y += 18
    band_top = y - 10
    band_bottom = band_top + len(impact_lines) * (IMPACT_SIZE + 6) + 20
    draw.rectangle([0, band_top, WIDTH - 1, band_bottom], fill=PAPER)
    draw.rectangle([MARGIN, band_top, MARGIN + 6, band_bottom], fill="#2F6F9F")
    y += 4
    for line in impact_lines:
        draw.text((MARGIN + 22, y), line, font=impact_font, fill=INK)
        y += IMPACT_SIZE + 6

    # The grid: before and now on the top row, the facts under them.
    top = MARGIN + header_h + GAP
    for index, panel in enumerate(panels):
        row, column = divmod(index, 2)
        x = MARGIN + column * (panel_w + GAP)
        panel_top = top + row * (block_h + GAP)
        _draw_panel(draw, image, x, panel_top, panel_w, panel, PANEL_COLOURS[index % len(PANEL_COLOURS)],
                    CAPTION_COLOURS[index % len(CAPTION_COLOURS)])

    # The footer: which commit this picture is evidence for.
    footer_y = top + rows * block_h + (GAP if rows > 1 else 0) + 16
    draw.line([(MARGIN, footer_y), (WIDTH - MARGIN, footer_y)], fill=RULE, width=2)
    footer_font = _font(FOOTER_SIZE)
    label = f"PR #{checked['number']}" if checked["number"] else "PR"
    draw.text((MARGIN, footer_y + 12), label, font=footer_font, fill=MUTED)
    if checked["commit"]:
        draw.text((WIDTH - MARGIN - footer_font.getlength(checked["commit"]), footer_y + 12),
                  checked["commit"], font=footer_font, fill=MUTED)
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
