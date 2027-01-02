# ADR 0005: The progress surface is one line

- Date: 2026-12-28 (records existing behaviour as a rule)

## Context

While a turn runs, the transcript has to say what is happening without becoming a log. In the visual lane the temptation is to draw the work as a card, or to give every step its own row. Both add height, and the reader does not scroll.

## Decision

The progress surface is one line in both lanes:

- Thinking shows as a single line, and while live it shows the newest words as tokens arrive.
- A run's finished steps fold into one line and expand on demand.
- A repeated note folds into the same line rather than stacking.
- No card is drawn for progress, and no step gets its own permanent row.

## Alternatives rejected

- **A progress card.** Rejected: it grows with the work and competes with the answer.
- **One row per step, always visible.** Rejected: the transcript becomes a log, which is the reading problem this feature exists to fix.
- **No progress at all.** Rejected: a slow turn then looks stuck.

## Consequences

- The fold has to keep the steps recoverable: expanding the line restores the names and activity.
- Anything that reports progress must fit one line, which caps what a tool may say in the transcript.
- The rule applies to both lanes, so a visual change cannot quietly add a progress card.

## Source

- Behaviour in `apps/desktop/src/components/assistant-ui/thread/turn-work-fold.tsx` (runs of steps fold into one line; thinking is already a single line) and `reasoning-snippet.tsx` (a live long line shows its newest words).
- The requirement was named as a decision to record in the documentation request of 2026-12-28.
