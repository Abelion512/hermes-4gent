# Regenerates docs/assets/codeql-shipped-targets.png.
# Needs Pillow (pip install pillow). Run from anywhere: python3 docs/flows/codeql-shipped-targets.py
import os
from PIL import Image, ImageDraw, ImageFont

W, H = 1500, 690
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

d.text((40, 24), "How it works: the CodeQL shipped-target scans", font=t, fill="#ffffff")
d.text((40, 70), "The code-scanning ruleset needs a result for every CodeQL configuration present on main. "
                "Two of the eight exist only if analyze-foreign-targets runs.", font=s, fill=G)


def box(x, y, w, hh, title, lines, col):
    d.rounded_rectangle((x, y, x + w, y + hh), radius=16, fill="#18202f", outline=col, width=3)
    d.text((x + 18, y + 12), title, font=b, fill=col)
    for i, line in enumerate(lines):
        d.text((x + 18, y + 44 + i * 25), line, font=s, fill="#dbe4f5")


def arrow(x1, y, x2, col=G):
    d.line((x1, y, x2, y), fill=col, width=4)
    d.polygon([(x2, y), (x2 - 14, y - 9), (x2 - 14, y + 9)], fill=col)


CONFIGS = [
    "actions", "c-cpp", "csharp", "javascript-typescript",
    "python", "rust", "rust-windows  <- missing", "rust-macos  <- missing",
]

d.text((40, 120), "BEFORE  (job gated on every pull request and push)", font=h, fill="#ff8a8a")
box(40, 158, 400, 248, "main: 8 CodeQL configurations", CONFIGS, "#6ea8ff")
arrow(440, 282, 500, "#ff8a8a")
box(500, 158, 400, 248, "analyze-foreign-targets", [
    "if: inputs.non_linux_lanes",
    "empty on pull_request and push",
    "-> job skipped",
    "0 results uploaded",
], "#ffd36e")
arrow(900, 282, 960, "#ff8a8a")
box(960, 158, 500, 248, "ruleset: code_scanning", [
    "expects 8, sees 6",
    "merge blocked:",
    "\"Code scanning is still expecting",
    " 2 results from CodeQL for <sha>\"",
    "auto-merge never fires",
], "#ff8a8a")

d.text((40, 432), "AFTER  (job runs on pull request and push, still on the Linux runner)", font=h, fill="#7ee0a1")
box(40, 470, 400, 185, "main: 8 CodeQL configurations", [
    "actions, c-cpp, csharp,",
    "javascript-typescript, python, rust,",
    "rust-windows, rust-macos",
], "#6ea8ff")
arrow(440, 562, 500, "#7ee0a1")
box(500, 470, 400, 185, "analyze-foreign-targets", [
    "runs on pull_request + push",
    "ubuntu-24.04, cargo target env",
    "6m47s macos / 9m37s windows",
    "no macOS or Windows runner",
], "#7ee0a1")
arrow(900, 562, 960, "#7ee0a1")
box(960, 470, 500, 185, "ruleset satisfied", [
    "8 of 8 results uploaded",
    "merge box clean",
    "auto-merge can merge without --admin",
], "#7ee0a1")

out = os.path.join(os.path.dirname(__file__), "..", "assets", "codeql-shipped-targets.png")
im.save(os.path.abspath(out))
print(os.path.abspath(out))
