"""Draw docs/flows/ci-run-tests-budget.png: the Run tests lane against its budget.

Numbers are the "Run tests" step of the six slices of main push b9ead14a (green, 2026-12-18
22:03Z) and of PR runs #277 / #318 / #266, read from the Actions jobs API on 2026-12-19.
Regenerate with:  python3 docs/flows/ci-run-tests-budget.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1280, 640
BG = (250, 250, 249)
INK = (24, 24, 27)
MUTED = (82, 82, 91)
GRID = (228, 228, 231)
BAR = (37, 99, 235)
BAR_MAIN = (30, 64, 175)
RED = (185, 28, 28)
GREEN = (21, 128, 61)

FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
BOLD = FONT_DIR / "DejaVuSans-Bold.ttf"
REG = FONT_DIR / "DejaVuSans.ttf"
MONO = FONT_DIR / "DejaVuSansMono.ttf"


def font(path, size):
    return ImageFont.truetype(str(path), size)


img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)

d.text((48, 36), "Run tests lane: 6 slices on a GitHub-hosted 4 vCPU runner", font=font(BOLD, 28), fill=INK)
d.text((48, 76), "seconds of the Run tests step (job total = this + ~45 s of checkout and setup)",
       font=font(REG, 16), fill=MUTED)

# plot area
x0, y0, x1, y1 = 96, 150, 1180, 500
MAX = 2800.0


def y_of(value):
    return y1 - (value / MAX) * (y1 - y0)


# gridlines every 600 s
for value in range(0, 2801, 600):
    y = y_of(value)
    d.line((x0, y, x1, y), fill=GRID, width=1)
    d.text((x0 - 62, y - 9), f"{value}", font=font(MONO, 14), fill=MUTED)

series = [
    ("main b9ead14a", [1897, 2199, 2331, 2120, 1816, 1946], BAR_MAIN),
    ("#277", [1605, 2351, 1569, 1593, 2412, 1798], BAR),
    ("#318", [1839, 1869, 2346, 2374, 1960, 2537], BAR),
    ("#266", [1883, 1517, 1535, None, 1476, 1613], BAR),
]

group_w = (x1 - x0) / len(series)
bar_w = 20
for gi, (label, values, colour) in enumerate(series):
    base_x = x0 + gi * group_w + 34
    for si, value in enumerate(values):
        bx = base_x + si * (bar_w + 6)
        if value is None:
            d.text((bx + 2, y1 - 18), "-", font=font(MONO, 14), fill=MUTED)
            continue
        top = y_of(value)
        d.rounded_rectangle((bx, top, bx + bar_w, y1), radius=4, fill=colour)
    d.text((base_x, y1 + 14), label, font=font(BOLD, 15), fill=INK)
    d.text((base_x, y1 + 34), "slices 1-6", font=font(REG, 13), fill=MUTED)

# budget lines
for value, label, colour in (
    (390, "old budget 390 s (16-core runner)", RED),
    (2600, "new budget 2600 s", GREEN),
):
    y = y_of(value)
    for x in range(x0, x1, 16):
        d.line((x, y, x + 8, y), fill=colour, width=2)
    label_font = font(BOLD, 15)
    lx, ly = x0 + 8, y - 30
    left, top, right, bottom = d.textbbox((lx, ly), label, font=label_font)
    d.rectangle((left - 6, top - 3, right + 6, bottom + 3), fill=BG)
    d.text((lx, ly), label, font=label_font, fill=colour)

d.text(
    (48, 556),
    "observed 1476-2537 s (3.8x-6.5x the old budget) on every run measured, main and PR alike;",
    font=font(REG, 15),
    fill=INK,
)
d.text(
    (48, 580),
    "the 75 min job timeout was never reached, and no slice hung: each one finished its files and reported a result.",
    font=font(REG, 15),
    fill=MUTED,
)

out = Path(__file__).with_suffix(".png")
img.save(out)
print(out)
