#!/usr/bin/env python3
"""Draw the two signals the update check answers, for the PR body.

Run it to rewrite docs/update/changelog-signals.png next to this file:

    python3 docs/update/changelog-signals.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

W, H = 1640, 900
BG = "#ffffff"
PANEL = "#f6f8fa"
BORDER = "#d0d7de"
INK = "#1f2328"
MUTED = "#6e7781"
GIT = "#1a7f37"
GITHUB = "#0969da"
FAIL = "#bc4c00"

SANS = "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf"
SANS_BOLD = "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf"
MONO = "/usr/share/fonts/truetype/dejavu/DejaVuSansMono.ttf"


def font(path, size):
    return ImageFont.truetype(path, size)


F_TITLE = font(SANS_BOLD, 34)
F_SUB = font(SANS, 20)
F_HEAD = font(SANS_BOLD, 21)
F_BODY = font(SANS, 18)
F_MONO = font(MONO, 16)
F_SMALL = font(SANS, 16)


def box(d, rect, radius=14, fill=PANEL, outline=BORDER):
    d.rounded_rectangle(rect, radius=radius, fill=fill, outline=outline, width=2)


def arrow(d, start, end, color=MUTED, width=3):
    d.line((start, end), fill=color, width=width)
    x, y = end
    d.polygon([(x, y), (x - 12, y - 7), (x - 12, y + 7)], fill=color)


def main():
    img = Image.new("RGB", (W, H), BG)
    d = ImageDraw.Draw(img)

    d.text((56, 40), "The update check answers two questions, from two sources", font=F_TITLE, fill=INK)
    d.text(
        (56, 88),
        "A failing GitHub compare can no longer hide an update, and a failed read can no longer erase the changelog.",
        font=F_SUB,
        fill=MUTED,
    )

    # Question 1
    box(d, (56, 150, 1560, 330))
    d.text((84, 176), "1. Is there an update?", font=F_HEAD, fill=INK)
    d.text((84, 214), "git rev-list --count HEAD..origin/<branch>", font=F_MONO, fill=GIT)
    d.text((600, 214), "local git, no network", font=F_SMALL, fill=MUTED)
    d.text(
        (84, 252),
        "No compare request, no read cap, no rate limit. This number drives the badge and the update button.",
        font=F_BODY,
        fill=INK,
    )
    d.text((84, 286), "A stale fetch understates it; it never invents an update and never hides one.", font=F_SMALL, fill=MUTED)

    # Question 2
    box(d, (56, 366, 1560, 690))
    d.text((84, 392), "2. What changed?", font=F_HEAD, fill=INK)
    d.text((84, 430), "GitHub compare", font=F_MONO, fill=GITHUB)
    d.text((300, 430), "the rows, capped by the payload read cap", font=F_SMALL, fill=MUTED)

    # success branch
    box(d, (84, 474, 700, 600), fill="#ffffff")
    d.text((108, 496), "read succeeded", font=F_SMALL, fill=GIT)
    d.text((108, 528), "rows shown, and the time they were read:", font=F_BODY, fill=INK)
    d.text((108, 560), "Changes as of 2026-12-19 12:53", font=F_MONO, fill=MUTED)

    # failure branch
    box(d, (740, 474, 1532, 636), fill="#ffffff")
    d.text((764, 496), "read failed", font=F_SMALL, fill=FAIL)
    d.text((764, 528), "the last list a check could read stays on screen,", font=F_BODY, fill=INK)
    d.text((764, 558), "with its time, plus one line naming the failure:", font=F_BODY, fill=INK)
    d.text((764, 592), "The newest changes could not be read, so this list is from", font=F_MONO, fill=FAIL)
    d.text((764, 618), "the last check that could", font=F_MONO, fill=FAIL)

    arrow(d, (700, 540), (736, 540))

    d.text(
        (84, 656),
        "Never \"no user-facing changes\", never a placeholder row: an unread list is not an empty list.",
        font=F_BODY,
        fill=INK,
    )

    # Cache
    box(d, (56, 726, 1560, 820))
    d.text((84, 750), "3. What is kept", font=F_HEAD, fill=INK)
    d.text(
        (84, 786),
        "success cached 24 h  ·  failure cached 5 min  ·  a failure never overwrites a stored success, it annotates it",
        font=F_BODY,
        fill=INK,
    )

    d.text(
        (56, 850),
        "Files: hermes_cli/source_check.py, apps/desktop/src/lib/keep-last-changelog.ts, apps/desktop/src/app/updates-overlay-idle.tsx",
        font=F_SMALL,
        fill=MUTED,
    )

    out = Path(__file__).with_suffix(".png")
    img.save(out)
    print(out)


if __name__ == "__main__":
    main()
