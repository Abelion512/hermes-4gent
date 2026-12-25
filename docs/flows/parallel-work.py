# Regenerates docs/assets/parallel-work.png.
# Needs Pillow (pip install pillow). Run from anywhere: python3 docs/flows/parallel-work.py
import os
from PIL import Image, ImageDraw, ImageFont

W, H = 1500, 630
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
t, b, s = font(BOLD, 34), font(BOLD, 22), font(REG, 19)
G = "#9fb0cc"
d.text((40, 26), "How it works: parallel branches, one merge gate", font=t, fill="#ffffff")
d.text((40, 74), "Each agent claims a case, owns one branch, and reports that branch's own checks.", font=s, fill=G)


def box(x, y, w, h, title, lines, col):
    d.rounded_rectangle((x, y, x + w, y + h), radius=16, fill="#18202f", outline=col, width=3)
    d.text((x + 18, y + 14), title, font=b, fill=col)
    for i, line in enumerate(lines):
        d.text((x + 18, y + 48 + i * 26), line, font=s, fill="#dbe4f5")


def arrow(x1, y, x2):
    d.line((x1, y, x2, y), fill=G, width=4)
    d.polygon([(x2, y), (x2 - 14, y - 9), (x2 - 14, y + 9)], fill=G)


lanes = [
    ("Case A - one owner", ["issue claimed, branch a/x", "CI: own lanes only", "report: head sha + lanes"], "#6ea8ff"),
    ("Case B - another agent", ["issue claimed, branch b/y", "CI runs beside A", "report: head sha + lanes"], "#7ee0a1"),
    ("Case C - a third branch", ["issue claimed, branch c/z", "CI runs beside A and B", "report: head sha + lanes"], "#ffd36e"),
]
ys = [140, 290, 440]
for (title, lines, col), y in zip(lanes, ys):
    box(40, y, 700, 130, title, lines, col)
    arrow(740, y + 65, 900)

box(900, 140, 300, 430, "Merge gate", ["rebase on main", "one PR at a time", "the same gate for all", "green is evidence,", "not a decision"], "#c3a6ff")
arrow(1200, 355, 1290)
box(1290, 300, 170, 110, "main", ["one merge", "at a time"], "#ffffff")

d.text((40, 588), "A second writer on a branch pushes over the first and cancels its running checks (ci.yaml groups by PR).", font=s, fill=G)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "parallel-work.png")
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
im.save(os.path.normpath(out))
print(os.path.normpath(out))
