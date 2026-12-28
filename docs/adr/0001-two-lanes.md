# ADR 0001: Two lanes, `default` and `visual`

- Date: 2026-12-28 (records a decision made in stages, 2026-11-17 to 2026-12-17)

## Context

An answer in the transcript can be drawn as text or as a generative UI. Abelion wants the visual form for his own reading, and he also wants the chat he already knows to stay available. A single lane would either force visuals on every answer or hide the feature.

## Decision

Every answer is drawn in one of two lanes:

- `default`: plain text and markdown. A program that arrives anyway is shown as text.
- `visual`: an OpenUI Lang program drawn by the official renderer with the Intelligent UI library.

The lane is a persisted appearance setting (`hermes.desktop.ui-mode.v1`), not a per-message instruction. Both lanes share one transcript, and switching the lane never rewrites history.

## Alternatives rejected

- **Per-message command** as the way to ask for a card. Rejected: the reader should not have to type a command to get a usable answer, and the model, not the reader, decides the shape of its answer.
- **Always visual.** Rejected: it breaks answers that are better as one sentence, and it removes the lane a reader can fall back to.
- **A separate app or tab for visuals.** Rejected: the point is the answer in the transcript, not another place to visit.

## Consequences

- The mode is read in more than one place (the transcript renderer, the composer note, the settings row), so a lane change is a cross-cutting change.
- The never-empty rule exists because of this decision: a lane switch can land on an answer that was not written for that lane (`docs/adr/0004-answers-never-empty-on-mode-switch.md`).
- A reader who never opens settings stays in `default`, which is why nothing may depend on visuals for basic use.

## Source

- "gw mau implement intelligent UI ke hermes" (2026-11-17 19:38).
- Mode as a setting: `apps/desktop/src/store/ui-mode.ts`, `apps/desktop/src/app/settings/appearance-settings.tsx`.
- Product framing: `docs/prd/intelligent-ui.md` §3.
