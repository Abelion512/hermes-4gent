# Regenerates docs/assets/webapp-endpoint-contention.png.
# Needs Pillow (pip install pillow). Run from anywhere: python3 docs/flows/webapp-endpoint-contention.py
import os
from PIL import Image, ImageDraw, ImageFont

W, H = 1500, 560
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
b = font(BOLD, 22)
s = font(REG, 19)
G = "#9fb0cc"

d.text((40, 26), "How it works: the webapp probes stop queueing behind other work", font=t, fill="#ffffff")
d.text((40, 74), "Two routes read a file. Neither needs the process-wide lock or a serial read order.", font=s, fill=G)


def box(x, y, w, h, title, lines, col):
    d.rounded_rectangle((x, y, x + w, y + h), radius=16, fill="#18202f", outline=col, width=3)
    d.text((x + 18, y + 14), title, font=b, fill=col)
    for i, l in enumerate(lines):
        d.text((x + 18, y + 50 + i * 27), l, font=s, fill="#dbe4f5")


def arrow(x1, y, x2):
    d.line((x1, y, x2, y), fill=G, width=4)
    d.polygon([(x2, y), (x2 - 14, y - 9), (x2 - 14, y + 9)], fill=G)


# Left: what the phone measured on build 0400205.
d.text((40, 130), "Before — measured on the device", font=b, fill="#ff8a8a")
box(40, 168, 640, 150, "/api/env", [
    "_profile_scope takes _SKILLS_PROFILE_LOCK",
    "session.create holds that lock for its whole span",
    "806 ms idle  →  5.6 s while a chat is being created",
], "#6ea8ff")
box(40, 348, 640, 150, "/api/status", [
    "four threadpool reads, one after another",
    "local · gateway · topology · active sessions",
    "0.7-1.3 s idle  →  7.8 s under one other request",
], "#ffd36e")

arrow(690, 333, 750)

# Right: the shape after the change.
d.text((780, 130), "After — independent work runs at once", font=b, fill="#7ee0a1")
box(780, 168, 680, 150, "/api/env", [
    ".env snapshot keyed (mtime_ns, size)",
    "no process lock for the current profile",
    "the lock stays for ?profile=<other home>",
], "#6ea8ff")
box(780, 348, 680, 150, "/api/status", [
    "asyncio.gather of the four independent reads",
    "cost = the slowest read, not their sum",
    "payload keys and values unchanged",
], "#ffd36e")

d.text((40, 522), "Same payloads, same values, same 401/200 gate — only the waiting changed.", font=s, fill=G)

out = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "assets", "webapp-endpoint-contention.png")
os.makedirs(os.path.dirname(os.path.abspath(out)), exist_ok=True)
im.save(os.path.normpath(out))
