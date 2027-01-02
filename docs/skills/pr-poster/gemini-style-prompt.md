# The request that draws a poster

**Derived, not independent.** This file must ask for exactly what `SKILL.md` in this folder specifies.
`SKILL.md` is the source of truth; if the two disagree, `SKILL.md` is right and this text is stale.
Change them in the order the Sync section of `SKILL.md` gives.

Paste this into Gemini, in the `Pembuatan Infografis PR` task, in **Task mode**, with the saved style
`@prinfographic` selected. Fill the three bracketed lines from the pull request's own diff, then send
it as one message. Nothing else is needed; the style carries the palette, the font and the medium.

```
New PR poster, one render, following @prinfographic.

Claim (title, at most 8 words): <one human sentence naming the consequence>
Scene (one physical object or place): <desk, frame, gate, lamp, engine, doorway>
State (the one thing that differs between the panels): <before -> after>

Composition I need back, because I will not fix it afterwards:
- Textured cream paper, and the artwork sits on the paper: keep a 40 to 60 px paper margin on the left,
  the right and the bottom, so the two panels never bleed to the canvas edge.
- Title: bold DejaVu Serif, two lines, centred, filling about the top quarter, with 40 to 60 px of
  clear paper between the top edge of the canvas and the first line of type. The title sits on the
  paper and does not hug the top edge. That title text and nothing else.
- Two equal side-by-side panels, identical crop, perspective and objects, differing in exactly one
  meaningful state.
- One thin vertical ink rule between the panels. It starts below the title and stops at the bottom
  edge of the panels. Never a wide gutter, never touching the title, never crossing the paper margin.
- One or two small drawn objects per panel on a plain paper field, with generous empty space around
  them. The objects do not fill the panel.
- Hand-inked engraving: fine cross-hatching, woodcut shading, visible paper grain, soft thin warm
  shadows. Not a photograph, not a 3D render, not glossy, not flat vector clipart.
- Palette #F2ECE1 paper, #2B2B28 ink, one small terracotta #B4593A accent on the changed panel only,
  #8C6747 for muted shading. No second vivid colour, no gradient, no glow, no neon.
- Bottom band: BEFORE and NOW, letterspaced serif, one under each panel.

Hard limits: no PR number, no commit SHA, no badge, no wordmark, no file or function name, no line or
test counts, no arrows, no crosses, no extra captions, and no words inside the panels. Do not copy a
subject, prop or wording from the reference posters.

Final file: 1024x1102 PNG, at or under 512000 bytes.
```

## Why this text and not a shorter one

Every bullet is a rule the render got wrong at least once: the panels bled to the edge, the divider
came back as a wide gutter that ran through the title, the title came back small with a large top
margin, the surface came back as photographic wood, and the objects filled the panel. Asking for the
geometry in the same message as the scene is what keeps the render inside
`docs/skills/pr-poster/SKILL.md`.

## After the render

Check the seven QC questions in the skill. If the margin, the rule or the band is off, compose it with
the script in the skill rather than re-prompting; a second render is a retry, not a habit.
