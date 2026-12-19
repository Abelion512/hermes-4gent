#!/usr/bin/env python3
"""Draw the before/after picture for "the update dialog names the update it counted".

The image is this file's output: run it and it rewrites
docs/update/update-copy-count-before-after.png next to itself. Nothing here reads
the repository, so the sentences below are the record of the change; keep them in
step with `git diff main fix/update-copy-names-commit-count`.

    python3 docs/update/update-copy-count-before-after.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1680, 940
BG = "#ffffff"
PANEL = "#f6f8fa"
BORDER = "#d0d7de"
INK = "#1f2328"
MUTED = "#6e7781"
WRONG = "#cf222e"
RIGHT = "#1a7f37"
CODE = "#0969da"

MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"
MONO_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono-Bold.ttf"
SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANS_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"


def font(path, size):
    return ImageFont.truetype(path, size)


F_TITLE = font(SANS_BOLD, 34)
F_SUB = font(SANS, 21)
F_LABEL = font(MONO_BOLD, 18)
F_BODY = font(SANS, 23)
F_CODE = font(MONO, 18)
F_NOTE = font(SANS, 19)


def panel(draw, box, label, label_ink):
    x0, y0 = box[0], box[1]
    draw.rounded_rectangle(box, radius=14, fill=PANEL, outline=BORDER, width=2)
    draw.text((x0 + 26, y0 + 20), label, font=F_LABEL, fill=label_ink)
    return y0 + 58


def wrapped(draw, text, xy, fnt, fill, width):
    """Draw `text` wrapped to `width` px; return the y below the last line."""
    x, y = xy
    line = ""
    for word in text.split():
        probe = f"{line} {word}".strip()
        if draw.textlength(probe, font=fnt) <= width:
            line = probe
            continue
        draw.text((x, y), line, font=fnt, fill=fill)
        y += fnt.size + 8
        line = word
    if line:
        draw.text((x, y), line, font=fnt, fill=fill)
        y += fnt.size + 8
    return y


def main():
    img = Image.new("RGB", (W, H), BG)
    draw = ImageDraw.Draw(img)

    draw.text((60, 44), "The update dialog names the update it counted", font=F_TITLE, fill=INK)
    draw.text(
        (60, 92),
        "One install, one status call: behind = 1, shownItems = 0 because the only commit "
        "behind is a ci commit the plain-language filter hides.",
        font=F_SUB,
        fill=MUTED,
    )

    # Statusbar: the surface that was already right, and the source both surfaces read.
    y = panel(draw, (60, 148, W - 60, 296), "STATUSBAR  (unchanged)", MUTED)
    draw.text((86, y), "# backend v1.0.7 (+1)", font=F_CODE, fill=INK)
    draw.text((86, y + 34), "tooltip: 1 commit behind main · Backend v1.0.7", font=F_CODE, fill=MUTED)
    draw.text(
        (86, y + 68),
        "behind = 1, straight from /api/hermes/update/check  ·  version-status.ts:98",
        font=F_NOTE,
        fill=CODE,
    )

    # Before: the body blamed the install type for an empty list the filter produced.
    y = panel(draw, (60, 330, W - 60, 588), "DIALOG BODY  —  before", WRONG)
    y = wrapped(
        draw,
        "A newer version is ready. Release notes aren’t available for this install type.",
        (86, y),
        F_BODY,
        INK,
        W - 200,
    )
    y = wrapped(
        draw,
        "No user-facing changes to list in this update",
        (86, y + 14),
        F_NOTE,
        MUTED,
        W - 200,
    )
    wrapped(
        draw,
        "shownItems = 0 fell through to availableBodyNoChangelog (update-copy.ts:97) while the "
        "statusbar above it said 1 commit behind main. The install is a git checkout: the notes "
        "exist, the filter dropped the one row.",
        (86, y + 26),
        F_NOTE,
        WRONG,
        W - 200,
    )

    # After: the same empty list, with the body naming the update instead of the install type.
    y = panel(draw, (60, 622, W - 60, 880), "DIALOG BODY  —  after", RIGHT)
    y = wrapped(
        draw,
        "A newer version of the connected Hermes backend is ready to install.",
        (86, y),
        F_BODY,
        INK,
        W - 200,
    )
    y = wrapped(
        draw,
        "No user-facing changes to list in this update",
        (86, y + 14),
        F_NOTE,
        MUTED,
        W - 200,
    )
    wrapped(
        draw,
        "shownItems = 0 && behind > 0 now selects availableBodyBackend / availableBody, so the "
        "body agrees with the statusbar and the list keeps saying why its rows are gone. No new "
        "string, no other language touched.",
        (86, y + 26),
        F_NOTE,
        RIGHT,
        W - 200,
    )

    out = Path(__file__).with_suffix(".png")
    img.save(out)
    print(f"wrote {out}")


if __name__ == "__main__":
    main()
