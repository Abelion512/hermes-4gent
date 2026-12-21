"""Draw docs/flows/openui-surface-settle.png: how the Aero geometry spec measures a card.

Regenerate with:  python3 docs/flows/openui-surface-settle.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1280, 620
BG = (250, 250, 249)
INK = (24, 24, 27)
MUTED = (82, 82, 91)
LINE = (212, 212, 216)
RED = (185, 28, 28)
RED_BG = (254, 242, 242)
GREEN = (21, 128, 61)
GREEN_BG = (240, 253, 244)
BLUE = (29, 78, 216)
BLUE_BG = (239, 246, 255)

FONT_DIR = Path("/usr/share/fonts/truetype/dejavu")
BOLD = FONT_DIR / "DejaVuSans-Bold.ttf"
REG = FONT_DIR / "DejaVuSans.ttf"
MONO = FONT_DIR / "DejaVuSansMono.ttf"


def font(path, size):
    return ImageFont.truetype(str(path), size)


img = Image.new("RGB", (W, H), BG)
d = ImageDraw.Draw(img)

d.text((48, 40), "Aero geometry spec: measure a card that has stopped moving", font=font(BOLD, 30), fill=INK)
d.text(
    (48, 84),
    "openui-surface.spec.ts - the transcript re-renders while the answer streams and when /skin switches",
    font=font(REG, 17),
    fill=MUTED,
)


def box(xy, w, h, fill, outline, radius=10):
    d.rounded_rectangle((xy[0], xy[1], xy[0] + w, xy[1] + h), radius=radius, fill=fill, outline=outline, width=2)


def arrow(x1, y1, x2, y2, color=MUTED):
    d.line((x1, y1, x2, y2), fill=color, width=2)
    d.polygon([(x2, y2), (x2 - 8, y2 - 5), (x2 - 8, y2 + 5)], fill=color)


# ── Before ─────────────────────────────────────────────────────────────
d.text((48, 140), "BEFORE", font=font(BOLD, 18), fill=RED)
box((48, 168), 540, 384, RED_BG, (252, 202, 202))

steps = [
    "measure() once",
    "null -> wait 250 ms, measure again",
    "20 retries = 5 s, then give up",
    "throw: 'the surface was not measurable'",
]
y = 196
for i, text in enumerate(steps):
    last = i == len(steps) - 1
    d.rounded_rectangle((72, y, 564, y + 62), radius=8, fill=(255, 255, 255), outline=(252, 202, 202), width=2)
    d.text((90, y + 12), text, font=font(MONO, 16), fill=RED if last else INK)
    d.text((90, y + 36), ["one reading of whichever DOM is mounted", "a re-render detaches the cards", "a skin switch plus a stream outlasts it", "on a build where the card was fine"][i],
           font=font(REG, 14), fill=MUTED)
    if not last:
        arrow(318, y + 62, 318, y + 76)
    y += 76

# ── After ──────────────────────────────────────────────────────────────
d.text((692, 140), "AFTER", font=font(BOLD, 18), fill=GREEN)
box((692, 168), 540, 384, GREEN_BG, (187, 247, 208))

after = [
    ("scrollIntoViewIfNeeded(), measure()", "the picked card is in view for the read"),
    ("null -> wait 250 ms, measure again", "the re-render is waited out, not failed on"),
    ("reading differs from the last -> measure", "a card still moving has no numbers yet"),
    ("reading repeats -> record row + screenshot", "the numbers come from a settled card"),
]
y = 196
for i, (text, sub) in enumerate(after):
    last = i == len(after) - 1
    d.rounded_rectangle((716, y, 1208, y + 62), radius=8, fill=(255, 255, 255), outline=(187, 247, 208), width=2)
    d.text((734, y + 12), text, font=font(MONO, 15), fill=GREEN if last else INK)
    d.text((734, y + 36), sub, font=font(REG, 14), fill=MUTED)
    if not last:
        arrow(962, y + 62, 962, y + 76, GREEN)
    y += 76

# ── Loop note ──────────────────────────────────────────────────────────
box((692, 512), 540, 40, BLUE_BG, (191, 219, 254), radius=8)
d.text((712, 521), "budget 120 s, the same order as the toBeVisible waits in this spec",
       font=font(REG, 15), fill=BLUE)

out = Path(__file__).with_suffix(".png")
img.save(out)
print(out)
