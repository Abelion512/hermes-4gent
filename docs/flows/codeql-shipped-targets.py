# Regenerates docs/assets/codeql-shipped-targets.png.
# Needs Pillow (pip install pillow). Run from anywhere: python3 docs/flows/codeql-shipped-targets.py
import os
from PIL import Image, ImageDraw, ImageFont

W, H = 1500, 770
im = Image.new("RGB", (W, H), "#0f1420")
d = ImageDraw.Draw(im)


def font(names, size):
    for n in names:
        try:
            return ImageFont.truetype(n, size)
        except OSError:
            pass
    return ImageFont.load_default(size)


REG = ["DejaVuSans.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", "Arial.ttf"]
BOLD = ["DejaVuSans-Bold.ttf", "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", "Arial Bold.ttf"]
t = font(BOLD, 34)
h = font(BOLD, 22)
b = font(BOLD, 20)
s = font(REG, 18)
G = "#9fb0cc"

d.text((40, 24), "How it works: one CodeQL workflow, two language sets", font=t, fill="#ffffff")
d.text((40, 68), "All eight configurations stay in codeql.yml. A pull request scans the three this fork ships;",
       font=s, fill=G)
d.text((40, 92), "the other five run on the weekly scan, a manual dispatch and a canary run.", font=s, fill=G)


def box(x, y, w, hh, title, lines, col):
    d.rounded_rectangle((x, y, x + w, y + hh), radius=16, fill="#18202f", outline=col, width=3)
    d.text((x + 18, y + 12), title, font=b, fill=col)
    for i, line in enumerate(lines):
        d.text((x + 18, y + 44 + i * 25), line, font=s, fill="#dbe4f5")


def arrow(x1, y, x2, col=G):
    d.line((x1, y, x2, y), fill=col, width=4)
    d.polygon([(x2, y), (x2 - 14, y - 9), (x2 - 14, y + 9)], fill=col)


d.text((40, 132), "ON A PULL REQUEST AND A PUSH  (3 jobs)", font=h, fill="#7ee0a1")
box(40, 170, 620, 178, "analyze", [
    "actions",
    "javascript-typescript",
    "python",
    "the areas this fork ships: linux x64,",
    "webapp, WhatsApp, Telegram",
], "#6ea8ff")

arrow(660, 265, 720, "#9fb0cc")

d.text((720, 132), "WEEKLY, DISPATCH, CANARY  (8 jobs)", font=h, fill="#ffd36e")
box(720, 170, 740, 300, "analyze + analyze-weekly + shipped targets", [
    "cpp            /language:c-cpp",
    "csharp",
    "rust",
    "rust-windows   x86_64-pc-windows-msvc",
    "rust-macos     aarch64-apple-darwin",
    "",
    "Monday 07:45 UTC schedule, workflow_dispatch,",
    "and the canary run (codeql-canaries.yml)",
], "#ffd36e")

d.text((40, 505), "WHAT STAYS, AND WHAT MOVES", font=h, fill="#dbe4f5")
box(40, 542, 700, 175, "every configuration keeps", [
    "its category (/language:...),",
    "its query suite and the local queries,",
    "its severity and the paths-ignore list,",
    "and its results in the Security tab",
], "#6ea8ff")
box(760, 542, 700, 175, "what changes", [
    "8 CodeQL jobs per pull request -> 3",
    "the other 5 run weekly instead of per PR",
    "detection window for those 5: weekly,",
    "not every pull request",
], "#ffd36e")

d.text((40, 736), "The code-scanning merge rule is off (Settings > Rulesets, 2026-12-19), so a pull request "
                  "is not required to produce the five weekly configurations.",
       font=s, fill=G)

out = os.path.join(os.path.dirname(__file__), "..", "assets", "codeql-shipped-targets.png")
im.save(os.path.abspath(out))
print(os.path.abspath(out))
