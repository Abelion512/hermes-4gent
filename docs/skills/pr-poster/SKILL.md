# The poster on every pull request

One picture per pull request, in `## Infografis`. Its job: a person who never opens the diff
sees what changed, in five seconds.

The poster is not evidence. Real screenshots stay in `## Tangkapan layar`, and the poster never
claims anything the screenshots or the tests do not back.

## When this applies

Every pull request, including ones with no visible surface. A script or CI change still gets a
poster; its subject is the state that changed, not a fake screen.

## Step 1: three facts, taken from the diff

1. What changes for the person using it.
2. Who is unaffected.
3. One state that can be compared: before, then after.

All three come from this pull request's own diff and tests, and they are already in the body
before anything is drawn. A number is used only when the number means something to a reader who
does not read code. Line counts are not impact.

## Step 2: the brief, three lines

- **Claim:** the title, one human sentence, at most 8 words.
- **Scene:** one object or place that can be drawn: a gate, a lamp, an engine, a frame, a door.
- **State:** what differs between the two panels.

## Step 3: the rules

- Title in a bold serif, one fixed type size for all posters, sentence case, at most two lines and 8 words, naming the consequence in human language. Never a file or function name.
- One drawn scene carrying exactly one visual metaphor per poster, not a box holding text.
- Before and after must differ in one glance: same crop, same position, same framing, exactly one
  thing different between the panels.
- Use one fixed palette: paper background `#f2ece1`, ink text and linework `#2b2b28`, and exactly one terracotta accent `#b4593a`.
- 1024x1024.
- The text must be readable. The title is the only text unless a label carries the change.
- Two-panel posters carry the words `BEFORE` and `NOW` under the panels, one under each half.
- No wordmark, no repository name in the picture.

## Reference output

Use the approved poster at [`reference.png`](reference.png) as the visual target. It must match one-to-one even if a different agent or model renders it. If a renderer cannot meet any measurement below, do not render; report the limit instead.

![Approved reference poster](reference.png)

Measurements are from `reference.png`. Coordinates are zero-based from the top-left; box widths and heights use half-open bounds. Ink bounds use pixels whose RGB channels are all below 95.

- Finished canvas: 1024 x 1102 px. The existing 1024 x 1024 rule is the base art before the existing 78 px label band.
- Title: bold serif, one fixed size for every poster, 98 px cap height (capital `T` bounds x=52..137, y=63..160). Sentence case, at most two lines. Visible baseline rows: y=161 and y=294. Overall title ink bounds x=52..981, giving 52 px left and 42 px right margins; line 1 bounds x=52..976, y=58..184; line 2 bounds x=55..981, y=185..322.
- Visible panel bounds: left x=25, y=364, w=471, h=623; right x=529, y=364, w=469, h=623. Keep the existing identical-crop rule for the before/after content.
- Center divider: 2 px dark core at x=511..512, y=364..986.
- `BEFORE` and `NOW` label baselines: y=1074; centers x=256 and x=768.
- The exact `reference.png` source is exempt from the 512,000-byte limit for generated evidence posters in `docs/pr-evidence`. Keep the source uncompressed and unresized so its measurements remain exact.
## Labels under the panels

Every two-panel poster carries `BEFORE` and `NOW`, one under each half, in the bottom margin. Never
on top of a panel, never inside it.

- All capitals, letterspaced, serif, the same ink as the title.
- The cheap way, and the one used today: do not re-render the picture. Append 78 px of paper to the
  bottom of the canvas, sampled from a corner pixel, then draw the two labels centred on each half
  (x at 25% and 75% of the width).
- The file ends up 1024x1102 instead of 1024x1024. That is expected and accepted.
- A poster that is not a before/after pair carries no labels; it holds one comparable state inside
  the picture instead.

```python
from PIL import Image, ImageDraw, ImageFont

POSTER = "/downloads/poster.png"
OUT = "/downloads/poster-labelled.png"
LABELS = ("BEFORE", "NOW")
TRACKING = 8
BAND = 78

im = Image.open(POSTER).convert("RGB")
w, h = im.size
paper = im.getpixel((4, 4))      # the paper tone, read from the corner rather than guessed
ink = (43, 43, 40)               # the same ink as the title

canvas = Image.new("RGB", (w, h + BAND), paper)
canvas.paste(im, (0, 0))
draw = ImageDraw.Draw(canvas)
font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSerif.ttf", 30)


def draw_tracked(draw, text, font, xy, fill, tracking):
    x, y = xy
    for ch in text:
        draw.text((x, y), ch, font=font, fill=fill)
        x += draw.textlength(ch, font=font) + tracking


for label, cx in zip(LABELS, (w * 0.25, w * 0.75)):
    width = sum(draw.textlength(c, font=font) for c in label) + TRACKING * (len(label) - 1)
    draw_tracked(draw, label, font, (cx - width / 2, h + 24), ink, TRACKING)

canvas.save(OUT)
```

## Step 4: forbidden

PR number, SHA, badges, risk meters, file lists, function names, line counts, empty boxes holding
two or three words, and one template reused for every pull request.

## Step 5: one render

Draw once. Do not produce variants.

Check the text from pixel crops, not from the whole image: the title, every label, every caption.
A picture whose text is broken is reported as broken and never pasted into a body.

At most one retry, and only when the brief was wrong, not when the model drifted.

## Proven prompt

This is the prompt behind the poster on PR #63, which the repository owner approved. Replace the
quoted title and the scene sentences; keep the frame.

```
Flat editorial poster illustration, square 1024x1024. Warm paper background (#f2ece1), all line work and type in dark ink (#2b2b28), exactly one accent color: muted terracotta (#b4593a). Visible paper grain, hand-printed editorial feel. No gradients, no glow, no neon, no 3D gloss.

Top of the poster: a title in a clean humanist serif, set on two lines, spelled exactly: "The version tag is gone from the bar". The title fills the top quarter.

Below the title: two large panels side by side, divided by one thin vertical rule. Both panels are exactly the same size and the same crop. Each panel shows the bottom half of the same small app window standing on the same plain desk surface: a rounded window body with three faint horizontal text lines inside, and a thin dark strip running along its base like a low shelf, with one small round indicator at the right end of that strip.

Left panel: a small paper tag hangs from the thin base strip on a short string, and the tag is printed with exactly: "v0.21.7".

Right panel: the identical window, the identical base strip, and no tag at all. The string and the tag are simply absent, leaving the same clean strip.

The two panels must differ in exactly one thing: the hanging tag. Same window shape, same text lines, same strip, same indicator, same desk, same shadows, same colors in both panels. No cross, no arrow, no replacement object, no extra mark in the right panel.

Add no other words anywhere: no version numbers other than v0.21.7, no PR numbers, no hashes, no badges, no wordmark, no logo, no risk meters, no caption.
```

Notes from that render:

- The model returns 1254x1254 even when asked for 1024. Resize to 1024x1024 before use.
- The panels drift a few pixels. What matters is that only one thing differs.
- Ask for one vertical rule between the panels, or the render comes back with two.

## Step 6: QC before pasting

Six questions, every answer yes.

1. Can I say what changed after five seconds?
2. Is there a drawn object or scene, rather than a box of text?
3. Is there one comparable state, before and after?
4. Zero PR numbers, SHAs, badges, risk meters, file lists?
5. Zero function names and file names?
6. Could this poster go on another pull request unchanged? If yes, it is a template: reject it.

## Where it goes

Committed to `docs/pr-evidence/<pr number>/<what it shows>.png`, and referenced from `## Infografis`
by its raw URL at the commit that added it. Under the picture goes one line naming the head that
contains the file and, when they differ, the head the picture was drawn for:

```
digambar untuk head `<sha that contains the file>` (kode yang digambar sama dengan `<sha drawn>`;
commit sesudahnya hanya menambah berkas gambarnya).
```

One poster per pull request, and the file is named for what the picture shows, not for the run. A
body attachment is not the route: it leaves the picture outside the tree, where the next person
cannot re-check or replace it.

## File size

A poster in the tree is a binary, and the repository guards fail any binary over 500 KiB.

- A 1024x1102 render comes back at 1.6-2 MB, so compress it before the commit, not after CI turns red.
- The proven command: `pngquant --quality=55-80 --speed 1 --strip --force --output out.png in.png`.
  Measured on 1 Jan 2027: 2,016,258 bytes in, 444,623 bytes out, and the labels stay sharp.
- Hard limit: 512000 bytes per file. Check the size before the commit.
- Do not lower the resolution and do not switch to JPEG; the picture has to look the same.

## Limits

Image generation is metered. One pull request, one render; a second render is a retry, not a habit.
When the quota runs out, report which pull requests are still waiting instead of drawing something
weaker.

Background: `docs/engineering/pr-infographic-spec.md` and `docs/engineering/pr-infographic-reference.md`.
