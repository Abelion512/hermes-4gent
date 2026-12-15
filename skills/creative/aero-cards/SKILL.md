---
name: aero-cards
description: Render a plan or checklist as a native Aero card.
version: 0.1.0
author: Abelion
license: MIT
platforms: [linux, macos, windows]
metadata:
  hermes:
    tags: [ui, card, wizard, checklist, steps, plan]
    category: creative
---

# Aero cards

## When to Use

The person asks in plain language for a procedure, a plan, a checklist or "next steps" ("bikin rencana", "langkah-langkah", "mulai dari mana"), and the answer is an ordered list of two to six steps. They never type the directive themselves; you pick the card.

Counter-triggers: a single fact, an explanation, or anything that is not an ordered list of steps stays prose. If the steps cannot be said in two to six short items, answer in prose.

## Emit one directive

One line, alone in its own paragraph, with a blank line before and after:

::ui{version="1" id="next-steps" kind="wizard" title="Next steps" steps="Review the draft|Pick one option|Confirm the result"}

- `id` is a lowercase slug, unique per card in the conversation.
- `title` is at most 80 characters of plain words.
- `steps` holds two to six items joined by `|`. No `|`, `"`, `{`, `}` or newline inside an item; keep each item under about 80 characters.
- Say the answer in one short sentence before the card. Never explain the syntax to the person.

## Writing the steps

- One clause per step. An exception gets its own step; never fold it into another step's text ("Biaya gratis, kecuali di atas 5 kg kena 25 ribu" is read as "gratis").
- When the steps are a schedule, put the running day range in the step, not only the duration: `Audit data (hari 1-2)`, `Siapkan server (hari 3-5)`. A reader who is asked "hari ke berapa domain dialihkan" otherwise has to add the durations up and gets it wrong.
- Keep the order the person must follow. If two steps can run in parallel, say so in the step text.

## Pitfalls

- Two directives on consecutive lines do not render; separate them with a blank line.
- A wizard with fewer than two steps is not a card. The host shows its words as plain text instead, so a one-step wizard loses the card and gains nothing.
- A malformed or incomplete directive falls back to plain text, so a broken card loses the answer. If the attributes will not fit the limits, answer in prose.
- The card only displays the steps; the person still acts. Never say the steps were completed.
