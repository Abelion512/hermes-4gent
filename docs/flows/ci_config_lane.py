#!/usr/bin/env python3
"""Render docs/flows/ci_config_lane.png.

The diagram is the PR's "how it works" picture: what a CI-config-only diff
(.github/** and nothing else) used to run, and what it runs after the
``ci_config`` lane. Regenerate with:

    python3 docs/flows/ci_config_lane.py

Only needs Pillow. Keep the layout edits here, not in the PNG.
"""

from __future__ import annotations

import pathlib

from PIL import Image, ImageDraw, ImageFont

SCALE = 2  # render at 2x, downscale nothing: the PNG is already crisp
W, H = 1500, 1000

BG = (247, 248, 250)
INK = (28, 32, 38)
MUTED = (104, 112, 124)
CARD = (255, 255, 255)
BORDER = (219, 223, 230)
RED_BG = (253, 240, 240)
RED_EDGE = (214, 138, 138)
RED_INK = (150, 52, 52)
GREEN_BG = (238, 248, 241)
GREEN_EDGE = (128, 186, 146)
GREEN_INK = (32, 112, 66)
BLUE_BG = (237, 243, 253)
BLUE_EDGE = (150, 176, 220)
BLUE_INK = (38, 74, 140)
GREY_CHIP = (241, 243, 246)

FONT_DIR = pathlib.Path("/usr/share/fonts/truetype/dejavu")
F_REG = FONT_DIR / "DejaVuSans.ttf"
F_BOLD = FONT_DIR / "DejaVuSans-Bold.ttf"
F_MONO = FONT_DIR / "DejaVuSansMono.ttf"


def font(path: pathlib.Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), size * SCALE)


img = Image.new("RGB", (W * SCALE, H * SCALE), BG)
d = ImageDraw.Draw(img)

f_title = font(F_BOLD, 30)
f_sub = font(F_REG, 16)
f_panel = font(F_BOLD, 20)
f_body = font(F_REG, 16)
f_small = font(F_REG, 14)
f_chip = font(F_REG, 15)
f_mono = font(F_MONO, 14)
f_stat = font(F_BOLD, 15)


def s(v: float) -> int:
    return int(round(v * SCALE))


def rounded(box, radius, fill, outline, width=2):
    d.rounded_rectangle([s(box[0]), s(box[1]), s(box[2]), s(box[3])],
                        radius=s(radius), fill=fill, outline=outline, width=s(width))


def text(xy, txt, f, fill=INK, anchor="la"):
    d.text((s(xy[0]), s(xy[1])), txt, font=f, fill=fill, anchor=anchor)


def chip(x, y, w, txt, fill=GREY_CHIP, ink=INK, edge=BORDER, f=None):
    h = 34
    rounded((x, y, x + w, y + h), 9, fill, edge, width=1)
    text((x + 12, y + h / 2), txt, f or f_chip, ink, anchor="lm")
    return y + h


def arrow(x1, y1, x2, y2, color=MUTED, width=2, head=8):
    d.line([s(x1), s(y1), s(x2), s(y2)], fill=color, width=s(width))
    if y1 == y2:
        d.polygon([(s(x2), s(y2)), (s(x2 - head), s(y2 - head * 0.6)),
                   (s(x2 - head), s(y2 + head * 0.6))], fill=color)
    else:
        d.polygon([(s(x2), s(y2)), (s(x2 - head * 0.6), s(y2 - head)),
                   (s(x2 + head * 0.6), s(y2 - head))], fill=color)


# ---- header -------------------------------------------------------------
text((60, 44), "A CI-config-only diff: what runs, before and after", f_title)
text((60, 86), "A pull request whose diff is .github/** and nothing else "
               "(workflows, composite actions).", f_sub, MUTED)

# ---- shared input -------------------------------------------------------
rounded((60, 128, 700, 214), 14, CARD, BORDER)
text((84, 146), "Diff = .github/** only", f_panel)
text((84, 178), "scripts/ci/classify_changes.py decides the lanes", f_body, MUTED)

# ---- before panel -------------------------------------------------------
BX0, BY0, BX1, BY1 = 60, 244, 1440, 546
rounded((BX0, BY0, BX1, BY1), 18, RED_BG, RED_EDGE)
text((BX0 + 24, BY0 + 22), "Before: a .github/ file failed open", f_panel, RED_INK)
text((BX0 + 24, BY0 + 54), "any path under .github/ turned every lane on", f_body, RED_INK)

arrow(380, 214, 380, 244, RED_EDGE)

# the fail-open rule
rounded((BX0 + 24, BY0 + 96, BX0 + 470, BY0 + 152), 12, CARD, RED_EDGE)
text((BX0 + 40, BY0 + 112), "if any path starts with .github/", f_mono, RED_INK)
text((BX0 + 40, BY0 + 132), "    every lane = true", f_mono, RED_INK)

chips_before = [
    (BX0 + 24, BY0 + 178, 260, "8 CodeQL legs"),
    (BX0 + 300, BY0 + 178, 260, "nix flake check"),
    (BX0 + 576, BY0 + 178, 300, "Python lints + 6 test slices"),
    (BX0 + 892, BY0 + 178, 240, "JS & TS matrix"),
    (BX0 + 24, BY0 + 222, 260, "Docs Site"),
    (BX0 + 300, BY0 + 222, 260, "Docker build"),
    (BX0 + 576, BY0 + 222, 300, "Catalog / Rust / desktop"),
    (BX0 + 892, BY0 + 222, 240, "Termux / remote"),
]
for x, y, w, label in chips_before:
    chip(x, y, w, label, fill=CARD, ink=RED_INK, edge=RED_EDGE)

text((BX0 + 24, BY0 + 272), "22 check names on a one-file workflow change", f_stat, RED_INK)

# ---- after panel --------------------------------------------------------
AX0, AY0, AX1, AY1 = 60, 576, 1440, 880
rounded((AX0, AY0, AX1, AY1), 18, GREEN_BG, GREEN_EDGE)
text((AX0 + 24, AY0 + 22), "After: the ci_config lane", f_panel, GREEN_INK)
text((AX0 + 24, AY0 + 54),
     "the edited workflow still runs in its own pull request, and tests/ci pins its shape",
     f_body, GREEN_INK)

arrow(380, AY0 - 30, 380, AY0, GREEN_EDGE)

rounded((AX0 + 24, AY0 + 92, AX0 + 620, AY0 + 186), 12, CARD, GREEN_EDGE)
text((AX0 + 40, AY0 + 106), "ci_config = all(.github/**, docs prose, assets)", f_mono, GREEN_INK)
text((AX0 + 40, AY0 + 128), "product lanes = false for those paths", f_mono, GREEN_INK)
text((AX0 + 40, AY0 + 150), "any product file in the diff keeps its lane on", f_mono, GREEN_INK)

chip(AX0 + 660, AY0 + 92, 420, "ci-config-tests  (just test tests/ci)", fill=CARD,
     ink=GREEN_INK, edge=GREEN_EDGE)
chip(AX0 + 660, AY0 + 134, 420, "CodeQL: actions leg only", fill=CARD,
     ink=GREEN_INK, edge=GREEN_EDGE)
chip(AX0 + 24, AY0 + 200, 480, "Required lanes report pass in seconds", fill=CARD,
     ink=GREEN_INK, edge=GREEN_EDGE)
chip(AX0 + 516, AY0 + 200, 480, "OSV + Dependency review unchanged", fill=CARD,
     ink=GREEN_INK, edge=GREEN_EDGE)
chip(AX0 + 1008, AY0 + 200, 348, "No product lane runs", fill=CARD,
     ink=GREEN_INK, edge=GREEN_EDGE)

text((AX0 + 24, AY0 + 252), "product lanes stay off, required contexts still report", f_stat, GREEN_INK)

# ---- footer -------------------------------------------------------------
text((60, 908), "CodeQL narrowing: a .github-only diff changes no Python, JS, C++, C# or Rust "
                "source, so those configurations have nothing to scan.", f_small, MUTED)
text((60, 934), "OSV and dependency review are untouched. Required contexts still report, so a "
                "merge never waits on a check that will not arrive.", f_small, MUTED)

out = pathlib.Path(__file__).with_name("ci_config_lane.png")
img = img.resize((W, H), Image.LANCZOS)
img.save(out, "PNG", optimize=True)
print(out)
