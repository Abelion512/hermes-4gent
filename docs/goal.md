# Goal: Intelligent UI in the Hermes transcript

Written 2026-12-28. Companion to `docs/prd/intelligent-ui.md`, `docs/sdd/intelligent-ui.md`, `docs/adr/` and `docs/progress.md`. Proof rules live in `docs/testing/intelligent-ui.md`.

## The goal

An ordinary prompt, typed by Abelion in the desktop app, produces an answer he understands faster than a paragraph: a table, a card he can pick from, a small map, a chart, a schedule. No special wording from him, no plugin to invoke, no command to type.

The goal is reached when all five hold on a real build:

1. `default` mode answers in plain text, and a program that arrives anyway is shown as text.
2. `visual` mode draws the answer with the Intelligent UI library.
3. Switching the mode never leaves an answer blank, in either direction.
4. A program that cannot be drawn says so and keeps the answer's words.
5. The reader can judge an answer's visual form with one short command, and that feedback never pollutes the transcript.

## What counts as proof

- A real build, not a component page. "bukan hermes" / "butuh e2e ke hermes" (2026-11-18 09:08).
- A plain prompt, not a prompt that names the card. A model echoing a supplied format proves nothing.
- A screenshot of the answer area, with the mode visible, plus the session id or the commit it was taken on.
- CI counted by hand from the API. Never green because a bot said so.
- A red that already existed on the base branch is named as inherited, with the run that shows it.

## Pit stops

Each pit stop is a small, provable step. A later pit stop does not start until the one before it is proven.

| # | Pit stop | State |
|---|---|---|
| P0 | The door (`?openui=1`), the transcript directive claims, and the mode setting | done |
| P1 | OpenUI Lang answers drawn in the transcript, with the generated library prompt | done on `feat/openui-lang-chat` |
| P2 | An answer never arrives empty when the mode changes | PR #41, open |
| P3 | Programs read by bracket depth, map rebuilt on the 9160 tree | PR #42, open as a draft |
| P4 | `/ui` feedback channel and its tables in `state.db` | built: `ok`, `bad <tag> [n] [- catatan]`, `undo`, `stats`, `list`, with status/owner/ref and the composer entry (PR into `feat/openui-lang-chat`) |
| P5 | Settings › Diagnostics › UI feedback page | designed, no code |

## What is deliberately held

- Merging anything. Every PR in this area stays open until Abelion says otherwise.
- The Settings › Diagnostics › UI feedback page. The rows it would show exist and are readable through `/ui list`; the page itself has no code.
- Any surface outside the chat area: sidebar, composer, settings, TUI.
