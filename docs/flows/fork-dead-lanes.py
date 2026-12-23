"""Regenerate fork-dead-lanes.png: which triggers this fork stops firing.

Run: python3 docs/flows/fork-dead-lanes.py
"""
import os

from PIL import Image, ImageDraw, ImageFont

W, H = 1100, 560
img = Image.new("RGB", (W, H), "#ffffff")
d = ImageDraw.Draw(img)
try:
    title = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 26)
    body = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 19)
    small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 16)
except OSError:
    title = body = small = ImageFont.load_default()

d.text((40, 28), "hermes-4gent: triggers removed, files kept", font=title, fill="#111111")

def panel(x, heading, sub, rows, colour):
    d.rectangle([x, 90, x + 490, 520], outline=colour, width=3)
    d.text((x + 18, 104), heading, font=body, fill=colour)
    d.text((x + 18, 128), sub, font=small, fill="#555555")
    y = 172
    for name, why in rows:
        d.text((x + 18, y), name, font=body, fill="#111111")
        d.text((x + 18, y + 24), why, font=small, fill="#555555")
        y += 58

panel(40, "on push to main", "never ran: every job gated to the upstream repo", [
    ("deploy-site.yml", "deploy jobs gated to NousResearch/hermes-agent"),
    ("deploy-docs-vercel.yml", "same gate"),
    ("desktop-deps-warm.yml", "same gate; 6-hourly schedule stays"),
    ("js-autofix.yml", "patch generator gated upstream"),
    ("skills-index.yml", "build gated; twice-daily schedule stays"),
], "#b42318")

panel(570, "on pull_request", "never ran: the job condition excludes it", [
    ("sandbox-image.yml", "build/publish gated upstream"),
    ("windows-bundle-sdk.yml", "job is `event != 'pull_request'`"),
], "#1d4ed8")

d.text((40, 528), "Kept on purpose: plugin-catalog-review-relay.yml (feeds the trusted-tier gate) and live-providers.yml (tag gate).",
       font=small, fill="#444444")
img.save(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fork-dead-lanes.png"))
print("wrote docs/flows/fork-dead-lanes.png")
