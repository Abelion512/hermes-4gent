---
title: "Aero Cards — Render a plan or checklist as a native Aero card"
sidebar_label: "Aero Cards"
description: "Render a plan or checklist as a native Aero card"
---

<!-- This page is auto-generated from the skill's SKILL.md by apps/docs/scripts/generate-skill-docs.py. Edit the source SKILL.md, not this page. -->

# Aero Cards

Render a plan or checklist as a native Aero card.

## Skill metadata

| | |
|---|---|
| Source | Bundled (installed by default) |
| Path | `skills/creative/aero-cards` |
| Version | `0.1.0` |
| Author | Abelion |
| License | MIT |
| Platforms | linux, macos, windows |
| Tags | `ui`, `card`, `wizard`, `checklist`, `steps`, `plan` |

## Reference: full SKILL.md

:::info
The following is the complete skill definition that Hermes loads when this skill is triggered. This is what the agent sees as instructions when the skill is active.
:::

# Aero cards

## When to Use

The person asks in plain language for a procedure, a plan, a checklist or "next steps" ("bikin rencana", "langkah-langkah", "mulai dari mana"), and the answer is an ordered list of two to six steps. They never type the directive themselves; you pick the card.

Counter-triggers: a single fact, an explanation, or anything that is not an ordered list of steps stays prose. If the steps cannot be said in two to six short items, answer in prose.

## Emit one directive

One line, alone in its own paragraph, with a blank line before and after:

::ui&#123;version="1" id="next-steps" kind="wizard" title="Next steps" steps="Review the draft|Pick one option|Confirm the result"&#125;

- `id` is a lowercase slug, unique per card in the conversation.
- `title` is at most 80 characters of plain words.
- `steps` holds two to six items joined by `|`. No `|`, `"`, `{`, `}` or newline inside an item; keep each item under about 80 characters.
- Say the answer in one short sentence before the card. Never explain the syntax to the person.

## Writing the steps

- One clause per step. An exception gets its own step; never fold it into another step's text ("Biaya gratis, kecuali di atas 5 kg kena 25 ribu" is read as "gratis").
- When the steps are a schedule, start each step with the owner and the running day range, then the work: `Bagas, hari 6-7: Uji beban`. A reader who is asked "hari ke berapa domain dialihkan" otherwise has to add the durations up and gets it wrong, and a reader that is asked who owns a step drops the name when it sits at the end of a long line.
- Keep the order the person must follow. If two steps can run in parallel, say so in the step text.

## What the renderer keeps

- A wizard shows at most eight steps. Steps nine and later are dropped without a warning, so a plan longer than eight steps must be split into two cards (or the tail written as prose).
- A flow card rejects seven nodes or more and falls back to plain text; keep it to six. Its node details appear only after a click, so never hide the answer's key fact inside a detail.
- A table card rejects nine rows or more; keep it to eight.
- Keep each step short. A long step is clipped at the end of its row rather than wrapped, so the tail of the sentence disappears.

## Rows and numbers, any card

- The number and the name lead the row; details follow after a colon. A row that reads `7. Pasang integrasi pembayaran (hari 14-15) - Bagas; ikut bergeser 1 hari` loses its owner on a weaker reader.
- One node, row or item per line. Never put two nodes on one line, and never join them with an arrow.
- One number per cell. A cell holding `90% uap dari laut; 1.200 mm/tahun` gets the wrong number quoted back; split it into two rows or two columns with the unit and what the number measures.

## Pitfalls

- Two directives on consecutive lines do not render; separate them with a blank line.
- A wizard with fewer than two steps is not a card. The host shows its words as plain text instead, so a one-step wizard loses the card and gains nothing.
- A malformed or incomplete directive falls back to plain text, so a broken card loses the answer. If the attributes will not fit the limits, answer in prose.
- The card only displays the steps; the person still acts. Never say the steps were completed.
