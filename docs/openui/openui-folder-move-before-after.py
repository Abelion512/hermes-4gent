#!/usr/bin/env python3
"""Draw the before/after picture for "OpenUI moves out of the aero plugin folder".

The image is the editable source's output: run this file and it rewrites
docs/openui/openui-folder-move-before-after.png next to it. Nothing here reads
the repository, so the file lists below are the record of the move; keep them in
step with `git diff --name-status main refactor/openui-out-of-aero`.

    python3 docs/openui/openui-folder-move-before-after.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1680, 1010
BG = "#ffffff"
PANEL = "#f6f8fa"
BORDER = "#d0d7de"
INK = "#1f2328"
MUTED = "#6e7781"
OPENUI = "#0969da"
AERO = "#8250df"

MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONO_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANS_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def font(path, size):
    return ImageFont.truetype(path, size)


F_TITLE = font(SANS_BOLD, 34)
F_SUB = font(SANS, 21)
F_HEAD = font(MONO_BOLD, 20)
F_BODY = font(MONO, 18)
F_SMALL = font(MONO, 16)
F_NOTE = font(SANS, 19)

MOVED = [
    "openui-chat.ts",
    "openui-chat.test.ts",
    "openui-chat-surface.tsx",
    "openui-surface.tsx",
    "openui-surface.test.tsx",
    "openui-surface-failure.test.tsx",
    "openui-lang.ts",
    "openui-lang.test.ts",
    "openui-monochrome.css",
    "intelligent-ui-surface.tsx",
    "intelligent-ui-surface.test.ts",
    "intelligent-ui-extensions.tsx",
    "intelligent-ui-extensions.css",
    "intelligent-ui-font.css",
    "intelligent-ui-gallery-programs.ts",
    "intelligent-ui-map.tsx",
]

STAYS = [
    ("plugin.ts", "/ plugin.test.ts", "registers directives"),
    ("aero-baseline.mjs", "/ .d.mts", "baseline card runtime"),
    ("forms.mjs", "/ .d.mts", "form schemas"),
    ("visual-card.mjs", "/ .d.mts", "visual card runtime"),
    ("reference-card.mjs", "/ reference-style.mjs", "reference card"),
    ("directive-contract.json", "/ .test.ts", "the directive contract"),
    ("chart-card … tokens", "/ 20 tests", "one per Aero card"),
]


def panel(d, box, radius=14):
    d.rounded_rectangle(box, radius=radius, fill=PANEL, outline=BORDER, width=2)


def main():
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)

    d.text((56, 44), "OpenUI moves out of the aero plugin folder", font=F_TITLE, fill=INK)
    d.text(
        (56, 90),
        "Pure move: 16 files change folder, no behaviour change, no grammar change, saved settings keep their values.",
        font=F_SUB,
        fill=MUTED,
    )

    # ---- before ------------------------------------------------------------
    left = (56, 148, 800, 800)
    panel(d, left)
    d.text((80, 172), "BEFORE", font=F_HEAD, fill=INK)
    d.text((80, 206), "apps/desktop/src/plugins/aero/    48 files", font=F_SMALL, fill=MUTED)
    d.text((80, 236), "one folder, two jobs", font=F_SMALL, fill=MUTED)

    d.text((80, 286), "OpenUI renderer, 16 files:", font=F_SMALL, fill=OPENUI)
    bx = [80, 80 + 330]
    for i, name in enumerate(MOVED):
        col = 0 if i < 8 else 1
        row = i if i < 8 else i - 8
        d.text((bx[col], 318 + row * 30), name, font=F_SMALL, fill=OPENUI)

    d.line((80, 566, 776, 566), fill=BORDER, width=2)

    d.text((80, 592), "Aero itself, 32 files, untouched:", font=F_SMALL, fill=AERO)
    d.text((80, 624), "plugin.ts / plugin.test.ts", font=F_SMALL, fill=AERO)
    d.text((80, 650), "aero-baseline.mjs, forms.mjs, visual-card.mjs", font=F_SMALL, fill=AERO)
    d.text((80, 676), "reference-card.mjs, reference-style.mjs", font=F_SMALL, fill=AERO)
    d.text((80, 702), "directive-contract.json, plugin.test.ts, 20 card tests", font=F_SMALL, fill=AERO)

    d.text(
        (80, 748),
        "A core renderer sat inside a plugin folder: it could not load without it.",
        font=F_NOTE,
        fill=MUTED,
    )

    # ---- after -------------------------------------------------------------
    right = (856, 148, W - 56, 800)
    panel(d, right)

    d.text((880, 172), "AFTER", font=F_HEAD, fill=INK)
    d.text((880, 206), "apps/desktop/src/openui/    16 files, core", font=F_SMALL, fill=OPENUI)

    bx = [880, 1200]
    for i, name in enumerate(MOVED):
        col = 0 if i < 8 else 1
        row = i if i < 8 else i - 8
        d.text((bx[col], 248 + row * 30), name, font=F_SMALL, fill=OPENUI)

    d.line((880, 512, W - 88, 512), fill=BORDER, width=2)

    d.text((880, 536), "apps/desktop/src/plugins/aero/    32 files, the plugin", font=F_SMALL, fill=AERO)
    y = 578
    for a, b, why in STAYS:
        d.text((880, y), a, font=F_SMALL, fill=AERO)
        d.text((880 + 250, y), b, font=F_SMALL, fill=AERO)
        d.text((880 + 510, y), "- " + why, font=F_SMALL, fill=MUTED)
        y += 26

    # ---- footer ------------------------------------------------------------
    d.line((56, 840, W - 56, 840), fill=BORDER, width=2)
    d.text((56, 866), "Why:", font=font(SANS_BOLD, 22), fill=INK)
    d.text(
        (128, 866),
        "OpenUI is core UI: it has to draw with the plugin absent, so the files move to src/openui/ and the plugin imports them.",
        font=F_NOTE,
        fill=INK,
    )
    d.text(
        (56, 906),
        "Unchanged on purpose: plugin.ts stays the plugin entry, every import follows its file, the switch key keeps its value, and the lane's spec list is the same list.",
        font=F_NOTE,
        fill=MUTED,
    )

    out = Path(__file__).with_suffix(".png")
    img.save(out)
    print(out)


if __name__ == "__main__":
    main()
