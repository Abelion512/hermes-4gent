"""Render docs/voice/failed-turn-note.png: how a failed turn reaches a live voice.

Run from the repo root:  python3 docs/voice/failed-turn-note.py
Kept in the repo so the diagram in the PR can be regenerated instead of redrawn.
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

HERE = Path(__file__).resolve().parent
WIDTH, HEIGHT = 980, 500
BG = (255, 255, 255)
INK = (24, 28, 38)
MUTED = (92, 100, 116)
BOX = (243, 245, 249)
EDGE = (206, 212, 224)
BAD = (196, 60, 60)
GOOD = (32, 128, 84)

FONT_DIR = Path('/usr/share/fonts/truetype/dejavu')
REGULAR = FONT_DIR / 'DejaVuSans.ttf'
BOLD = FONT_DIR / 'DejaVuSans-Bold.ttf'


def font(path: Path, size: int) -> ImageFont.FreeTypeFont:
    return ImageFont.truetype(str(path), size) if path.exists() else ImageFont.load_default(size)


TITLE = font(BOLD, 24)
LABEL = font(BOLD, 15)
BODY = font(REGULAR, 14)
SMALL = font(REGULAR, 12)

img = Image.new('RGB', (WIDTH, HEIGHT), BG)
draw = ImageDraw.Draw(img)


def box(x, y, w, h, title, lines, *, edge=EDGE, title_color=INK):
    draw.rounded_rectangle((x, y, x + w, y + h), radius=10, fill=BOX, outline=edge, width=2)
    draw.text((x + 14, y + 12), title, font=LABEL, fill=title_color)
    ty = y + 36
    for line in lines:
        draw.text((x + 14, ty), line, font=BODY, fill=MUTED)
        ty += 18


def arrow(x1, y1, x2, y2, color=INK):
    draw.line((x1, y1, x2, y2), fill=color, width=2)
    draw.polygon([(x2, y2), (x2 - 8, y2 - 5), (x2 - 8, y2 + 5)], fill=color)


draw.text((40, 26), 'A failed turn must not reach the live voice as "finished"', font=TITLE, fill=INK)
draw.text((40, 60), 'Hermes closes the failed turn with a boundary row that is a system notice, so the speech collector never sees it.',
          font=SMALL, fill=MUTED)

box(40, 92, 360, 66, '1. the turn fails',
    ['agent/turn_finalizer.py: finalize_turn(..., failed=True)'])
arrow(400, 125, 452, 125)

box(452, 92, 488, 66, '2. Hermes writes the boundary row',
    ['assistant row, display_kind = "failed_turn"'])
arrow(696, 158, 696, 196)

box(452, 196, 488, 66, '3. the client hydrates it as a system row',
    ['hydration.ts: role = "system" -> collectUnspokenTurnSpeech() skips it'])
arrow(640, 262, 300, 318)
arrow(760, 262, 760, 318)

box(40, 318, 440, 108, 'BEFORE: "no reply" read as finished',
    ['voiceFinishedNote(null)',
     '"the task is finished; there was no result to say"',
     'the voice reports work nobody did'],
    edge=BAD, title_color=BAD)

box(520, 318, 420, 108, 'AFTER: the turn is known to have failed',
    ['voiceFinishedNote(null, true, failed=true)',
     '"the task did NOT finish ... nothing was completed"',
     'the voice says it did not go through'],
    edge=GOOD, title_color=GOOD)

draw.text((40, HEIGHT - 34),
          'live take, 19 Dec 2026: "Tugasnya sudah selesai, saya sudah menyiapkan beberapa pilihan suara baru untuk Anda."',
          font=SMALL, fill=MUTED)

img.save(HERE / 'failed-turn-note.png')
print('wrote', HERE / 'failed-turn-note.png')
