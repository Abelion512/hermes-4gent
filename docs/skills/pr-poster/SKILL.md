# The poster on every pull request

One picture per pull request, attached in `## Infographic`. Its job: a person who never opens the diff
sees what changed, in five seconds.

The poster is not evidence. Real screenshots stay in `## Screenshots`, and the poster never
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

- Title in a bold serif, set in one fixed size across posters, sentence case, at most two lines. Keep it
  large and close to the left edge, following the measured title bounds below. Name the human
  consequence, never a file or function.
- Use finely grained warm paper for the background, not a flat fill. Give drawn objects visible depth
  with soft gradients and gentle shadows, not flat line art.
- Keep the palette to paper `#f2ece1`, ink `#2b2b28`, and one strong terracotta accent `#b4593a`.
  Other tones may appear as muted shading, but no second vivid accent is allowed.
- One drawn scene carrying exactly one visual metaphor per poster, not a box holding text.
- Before and after must differ in one glance: same crop, same position, same framing, exactly one
  thing different between the panels.
- Base art is 1024x1024. Two-panel posters carry `BEFORE` and `NOW` beneath their respective panels.
- Text is limited to the title, those two required panel labels, and words that belong to the metaphor
  itself (for example, a version tag). No wordmark, numeric line, PR number, or SHA in the image.

## Reference output

A conformance render must be generated from the written skill and test-specific scene brief only; do
not supply a visual reference image to the generator. Compare the finished output against the
measured target below. Position measurements must be within 2 px, and line thickness within 1 px;
paper grain and soft dimensional shading must also be present. A flat, line-art render fails even
when its coordinates match. If it fails, revise the written instructions before treating the spec as
conformant.

The target measurements use zero-based coordinates from the top-left. Box widths and heights use
half-open bounds. Ink bounds use pixels whose RGB channels are all below 95.

- Finished canvas: 1024 x 1102 px. The existing 1024 x 1024 rule is the base art before the existing 78 px label band.
- Title: bold serif, one fixed size for every poster, 98 px cap height (capital `T` bounds x=52..137, y=63..160). Sentence case, at most two lines. Visible baseline rows: y=161 and y=294. Overall title ink bounds x=52..981, giving 52 px left and 42 px right margins; line 1 bounds x=52..976, y=58..184; line 2 bounds x=55..981, y=185..322.
- Visible panel bounds: left x=25, y=364, w=471, h=623; right x=529, y=364, w=469, h=623. Keep the existing identical-crop rule for the before/after content.
- Center divider: 2 px dark core at x=511..512, y=364..986.
- `BEFORE` and `NOW` label baselines: y=1074; centers x=256 and x=768.
These measurements define the target; keep them unchanged unless verified evidence shows the written spec is wrong.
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

## Step 5: one scene render and one composition pass

Generate one scene-only artwork for this PR. The generator is not the layout engine: do not ask it to
place the title, labels, divider, panel coordinates, or final canvas. Any lettering it creates is
never used. After the render, crop the left and right scene areas using the same source dimensions,
then place them in the measured panel boxes without changing their framing. Use the numeric geometry
in this skill to compose the 1024 x 1102 output and draw the title, divider, and labels separately.

For a conformance render, build the image from the written skill and a test-specific scene brief
only. Do not supply a visual reference image to the generator. Measure the composed output against
the target geometry above. Keep the composition rules and coordinates unchanged unless measurements
prove the written spec is wrong; do not adjust coordinates to excuse model drift.

Check the title and both labels from pixel crops. If any text is broken, report it and do not use the
image. One render is the rule; at most one retry is allowed only when the scene brief was wrong, not
when the generator drifted.

## Scene prompt example

Use this as a starting point for scene artwork only. Replace the scene description with one that
explains the PR's own change. Do not ask the generator to render any text or layout.

```
Textured editorial artwork for two side-by-side poster panels. Fine paper grain, softly shaded
objects, gentle gradients and shadows, with a hand-printed feel. Keep warm paper and dark ink tones
with one vivid terracotta accent. Show the same simple scene in both panels with identical framing
and lighting. Change exactly one meaningful detail between left and right. No text, letters, logos,
badges, numbers, borders, or layout marks. Do not draw a title, labels, divider, margins, or frame.
```

The #63 poster established this textured, softly shaded style. Compare only after generation. Keep
any lettering and layout from the generator out of the final poster.

## Step 6: QC before attaching

Six questions, every answer yes.

1. Can I say what changed after five seconds?
2. Is there a drawn object or scene, rather than a box of text?
3. Is there one comparable state, before and after?
4. Zero PR numbers, SHAs, badges, risk meters, file lists?
5. Zero function names and file names?
6. Could this poster go on another pull request unchanged? If yes, it is a template: reject it.

## Where it goes

Upload exactly one poster as an image attachment in the GitHub PR body. Link the returned attachment URL under `## Infographic`, then put exactly one line below it:

```
digambar untuk head `<short sha of the PR head>`
```

The line must match the PR head for which the poster was drawn. If later commits change the head, update the line only if the poster still depicts that head; otherwise redraw and attach a conforming poster. The poster stays out of git history; do not add a copy in the repository.

## File size

Keep the attached poster at the measured 1024 x 1102 resolution. Check the image after upload to confirm it renders clearly and its dimensions remain intact. Do not lower the resolution or switch to JPEG; the picture has to look the same.

## Limits

Image generation is metered. One pull request, one render; a second render is a retry, not a habit.
When the quota runs out, report which pull requests are still waiting instead of drawing something
weaker.

Background: `docs/engineering/pr-infographic-spec.md` and `docs/engineering/pr-infographic-reference.md`.
