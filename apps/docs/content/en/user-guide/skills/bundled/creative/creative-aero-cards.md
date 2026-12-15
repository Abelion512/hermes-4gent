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
| Version | `0.2.0` |
| Author | Abelion |
| License | MIT |
| Platforms | linux, macos, windows |
| Tags | `ui`, `card`, `wizard`, `checklist`, `steps`, `plan` |

## Reference: full SKILL.md

:::info
The following is the complete skill definition that Hermes loads when this skill is triggered. This is what the agent sees as instructions when the skill is active.
:::

# Aero Cards Skill

Turns a plain-language request for a plan or checklist into one native Aero wizard card, so the person reads
an ordered list instead of a paragraph and never types the directive themselves. It writes one card kind only
(wizard); it does not add new kinds, render anything itself, or act on the person's behalf.

## When to Use

The person asks in plain language for a procedure, a plan, a checklist or "next steps" ("bikin rencana",
"langkah-langkah", "mulai dari mana"), and the answer is an ordered list of two to eight steps.

Counter-triggers: a single fact, an explanation, or anything that is not an ordered list of steps stays prose.
If the steps cannot be said in two to eight short rows, answer in prose or split the plan into two cards.

## Prerequisites

The surface must be one that renders Aero cards (the Hermes desktop with the Aero plugin loaded). Without the
renderer the directive shows as text, so answer in prose instead. Nothing else is needed: no key, no network.

## How to Run

Emit one directive line, alone in its own paragraph, with a blank line before and after:

::ui&#123;version="1" id="next-steps" kind="wizard" title="Next steps" steps="Review the draft|Pick one option|Confirm the result"&#125;

## Quick Reference

| Field | Rule |
|---|---|
| `version` | always `1` |
| `id` | lowercase slug, unique per card in the conversation |
| `title` | at most 80 characters, plain words |
| `steps` | two to eight rows joined by `\|`, each row around 60 characters |
| row order | owner and running day range first when the plan has them: `Bagas, hari 6-7: Uji beban` |
| what the renderer keeps | 8 steps, 6 flow nodes, 8 table rows; a row past 60 characters wraps onto a second line instead of being cut, up to 160 characters |

## Procedure

1. Decide whether the answer is an ordered list of two to eight steps. If not, answer in prose and stop.
2. Write the rows: one clause per row, the owner and day range first when they exist, no `|`, `"`, `{`, `}` or
   newline inside a row, and keep every row near 60 characters so it reads on one line. A longer row wraps, so it
   still shows, but it makes the list harder to scan.
3. Say the answer in one short sentence, then emit the directive on its own line.
4. Never explain the syntax to the person, and never claim the steps were completed.

## Pitfalls

- An exception folded into another row is read as the row's first word ("Biaya gratis, kecuali di atas 5 kg
  kena 25 ribu" is answered "gratis"). Give the exception its own row.
- A schedule that lists only durations forces the reader to add them up; put the running day range in the row.
- A wizard with fewer than two steps is not a card: the host shows its words as plain text instead.
- Steps nine and later are dropped without a warning. A row past 60 characters wraps instead of being cut, but only up to 160 characters: past that the row is cut, and a flow or table value over 160 is refused.
- Two directives on consecutive lines do not render; separate them with a blank line.
- A malformed directive falls back to plain text, so a broken card loses the answer.

## Verification

The card rendered when the transcript shows a numbered list with its own progress counter and the row controls.
If the transcript shows the sentence alone, the directive did not render: check the two-step minimum, the row
count and the 60-character row limit, then answer in prose rather than retrying blindly.
