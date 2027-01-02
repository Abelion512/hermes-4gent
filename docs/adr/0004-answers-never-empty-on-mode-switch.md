# ADR 0004: An answer never arrives empty when the mode changes

- Date: 2026-12-28 (rule stated as a requirement; enforced by PR #41)

## Context

Two lanes and one transcript mean a message can be read under a lane it was not written for: a program in `default`, or prose in `visual`. The first implementation lost the answer in that case. The message rendered as nothing, which is worse than an ugly answer.

## Decision

No path may render an empty answer. Concretely:

1. A program that arrives in `default` is shown as text.
2. A program that cannot be parsed or drawn gets one short notice and keeps the answer's words.
3. The composer note handler always runs; it picks the emission note in `visual` and the suppression note otherwise, instead of returning early when the mode is not visual.
4. The contribution that carries the note is registered whether or not the page was opened with `?openui=1`.

## Alternatives rejected

- **Render nothing and wait for the next turn.** Rejected: the reader loses the answer.
- **Re-run the model on a lane change.** Rejected: it spends a turn to fix a display problem, and it rewrites history.
- **Draw an approximate card.** Rejected: it invents content. The rule is that the model's words are the model's words.

## Consequences

- Every new surface must answer "what does the reader see in `default`?" before it ships.
- The reader can switch lanes freely, which is what makes the setting safe to expose.
- The fallback lives in more than one place (`markdown-text.tsx`, `lang-surface.tsx`, the note handlers), so a change to the rendering path must check all of them.

## Source

- PR #41 (`fix/openui-renderer-tolerant`), commits `dd31c2ea7`, `af30950dd`, `c035c5dd1`.
- Requirement restated by Abelion on 2026-12-28 as part of this documentation set.
