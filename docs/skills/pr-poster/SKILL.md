# The poster on every pull request

One picture per pull request, referenced from `## Infographic`. Its job: a person who never opens the diff
sees what changed, in five seconds.

The poster is not evidence. Real screenshots stay in `## Screenshots`, and the poster never claims
anything the screenshots or the tests do not back.

**This file is the single source of truth.** The saved Gemini style `PR Infographic`
(`@prinfographic`, https://gemini.google.com/library/styles/7ba2d971-fdd3-45de-86a1-f34f20dd034e) and
the request text beside this file in `gemini-style-prompt.md` both follow it. When the two disagree,
this file is right and they are wrong.

## When this applies

Every pull request, including ones with no visible surface. A script or CI change still gets a
poster; its subject is the state that changed, not a fake screen.

## Step 1: three facts, taken from the diff

1. What changes for the person using it.
2. Who is unaffected.
3. One state that can be compared: before, then after.

All three come from this pull request's own diff and tests, and they are already in the body before
anything is drawn. A number is used only when the number means something to a reader who does not
read code. Line counts are not impact.

## Step 2: the brief, three lines

- **Claim:** the title, one human sentence, at most 8 words.
- **Scene:** one object or place that can be drawn: a gate, a lamp, an engine, a frame, a door.
- **State:** what differs between the two panels.

## Step 3: the style, exactly

**Palette.** Paper `#F2ECE1`, ink `#2B2B28`, one muted terracotta accent `#B4593A`, and `#8C6747` for
muted shading. No second vivid colour, no gradient, no glow, no neon.

**Font.** DejaVu Serif for the title and for the two labels.

**Medium.** Hand-inked vintage editorial engraving, risograph-flavoured: fine ink cross-hatching,
woodcut shading, visible warm paper grain, soft and thin warm shadows. Not a photograph, not a 3D
render, not glossy, not flat sterile vector clipart.

**Composition, top to bottom.**

1. **Paper first.** The canvas is textured cream paper, and the artwork sits on the paper. Keep a
   paper margin of 40 to 60 px on the left, the right and the bottom, so the panels never bleed to
   the canvas edge.
2. **Title.** One claim, at most 8 human words, bold DejaVu Serif, two lines, centred,
   filling about the top quarter of the canvas. Name the human consequence, never a file or function.
   Leave clear paper above it: 40 to 60 px of empty paper between the top edge of the canvas and the
   first line of type, the same measure as the side margins. The title sits on the paper, it does not
   hug the top edge, and it never gets pushed up to make room for a taller panel.
3. **Two panels.** Two equal side-by-side panels with identical crop, perspective, framing and
   objects, differing in exactly one meaningful state. Each panel holds one or two small drawn
   objects on a plain paper field, with generous empty space around them; the objects do not fill the
   panel.
4. **One rule.** A single thin vertical ink rule separates the panels. It starts below the title and
   stops at the bottom edge of the panels; it never touches the title and never crosses the paper
   margin. It is a hairline, not a gutter.
5. **Accent once.** The terracotta appears exactly once, small, and on the panel that changed: a sun,
   a corner, a wheel, a lamp shade, a clip.
6. **Labels.** `BEFORE` and `NOW` beneath their own panel, all capitals, letterspaced serif, the same
   ink as the title, inside a 78 px bottom band. Final canvas 1024 x 1102.

**One metaphor per poster.** Ground the scene in one concrete physical object or place: a desk, a
frame, a gate, a lamp, an engine, a doorway. One visual metaphor, not a box holding text.

## Sync: when the spec changes

The style exists in two places that a person can edit, so they drift unless the order is fixed. When
a rule changes, run these four steps in this order and do not skip ahead:

1. Update this file. It is the source of truth; nothing else may lead.
2. Update `gemini-style-prompt.md` so it still asks for exactly what this file specifies.
3. Update the saved style `PR Infographic` in the Gemini library, so its guidelines, palette, font and
   reference posters say the same thing.
4. Only then draw. Every poster made between step 1 and step 3 is drawn against a stale style.

How to check the three are in step: put a fresh render next to the nine reference posters in the
saved style. Compare the paper margin, the empty space above the title, the title size and centring,
the divider (thin, partial, starting below the title), the amount of empty paper around the objects,
and the single small terracotta accent. A difference in any of those means the style and this file
have drifted, not that the render is unlucky.

## Step 4: forbidden

- PR numbers, commit SHAs, badges, verdict stamps, risk meters, wordmarks, file lists, tables, scores.
- File names, function names, line counts, test counts.
- Arrows, crosses, ticks, extra captions, callouts, or any word inside a panel.
- Gradients, glow, neon, glossy 3D rendering, flat sterile vector clipart, bright multi-colour palettes.
- Copying a literal subject, prop or wording from the reference posters. A poster that could go on
  another pull request unchanged is a template: reject it.

## Step 5: one render and one composition pass

Ask Gemini in the `Pembuatan Infografis PR` task, in Task mode, with the text in
`gemini-style-prompt.md`, filled in with this pull request's claim, scene and state. That task carries
the saved style `@prinfographic` and the house feedback, so it is the only place a poster is drawn.

The generator draws the scene and the title; it is not trusted to place the band, the divider or the
margins. After the render, measure the output against the three measures Step 3 fixes: the 40 to 60 px
paper margin, the thin divider that starts below the title and stops at the panel bottom, and the
78 px label band on a 1024 x 1102 canvas. If any of them is off, compose the missing parts
yourself:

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

One render is the rule. At most one retry, and only when the brief was wrong, not when the generator
drifted.

## Step 6: QC before committing

Seven questions, every answer yes.

1. Can I say what changed after five seconds?
2. Is there a drawn object or scene, rather than a box of text?
3. Is there one comparable state, before and after, differing in exactly one thing?
4. Is there a cream paper margin on the left, the right and the bottom, or did the panels bleed to the edge?
5. Is the divider a thin rule that starts below the title and stops at the panel bottom?
6. Is the title two centred serif lines in the top quarter, with clear paper above it and not touching the top edge?
7. Zero PR numbers, SHAs, badges, wordmarks, file names, function names, line counts, arrows, extra captions?

## Where it goes

Upload exactly one poster per pull request as a GitHub attachment, and never commit it. The poster is
evidence for one body, not a repository artifact.

1. Open the pull request's comment box and paste the PNG into it; dragging the file in works too.
   GitHub uploads it and inserts the markdown for you. The description editor's attach control opens a
   native file dialog instead, so the comment box is the surface that works from a browser.
2. Copy the `https://github.com/user-attachments/assets/<uuid>` URL out of the markdown GitHub inserted.
   Do not post the comment: the upload has already happened. Clear the box and leave.
3. Put that markdown under `## Infographic`, with exactly one line below it:

```
![the claim](https://github.com/user-attachments/assets/<uuid>)
digambar untuk head <full head sha>
```

Never commit the poster, never put it under `docs/`, and never point the body at a
`raw.githubusercontent.com` URL. An attachment URL keeps working when the branch moves; a committed
binary stays in the repository history for good.

The stamp line names the head the poster was drawn for. If a later commit changes the head, update that
line only while the poster still depicts that head; otherwise draw it again and attach the new image.

## File size

Keep the committed poster at 1024 x 1102 and at or under 512000 bytes as a PNG. Check the image after
it is committed to confirm it renders clearly and its dimensions remain intact. Do not lower the
resolution or switch to JPEG; the picture has to look the same. When a render comes back smaller than
1024 wide, scale it up to 1024 x 1102 before committing rather than committing it short.

## Limits

Image generation is metered. One pull request, one render; a second render is a retry, not a habit.
When the quota runs out, report which pull requests are still waiting instead of drawing something
weaker.

Background: `docs/engineering/pr-infographic-spec.md` and
`docs/engineering/pr-infographic-reference.md` are archives of how this was researched. They are not a
second specification.
