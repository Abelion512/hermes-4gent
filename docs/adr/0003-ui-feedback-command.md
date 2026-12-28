# ADR 0003: `/ui` is a feedback channel, stored in the gateway `state.db`

- Date: 2026-12-28 (design decided 2026-12-27 23:48, amended 2026-12-28)

## Context

Judging a visual answer needed a channel that does not pollute the transcript. A thumbs control inside the message was the first idea and was rejected: a reaction on a message does not say whether the UI was good, and it adds chrome to every answer.

## Decision

`/ui` is a feedback command for the visual lane, captured in the message pipeline before the model is called, so it never becomes a message.

Commands: `/ui ok`, `/ui bad gambar|layout|kosong|lambat|link`, `/ui undo`, `/ui stats`, `/ui list`.

Storage is the existing gateway SQLite database (`/data/lang-home/state.db`), two tables:

- `ui_feedback(id, ts, session_id, message_id, answer_index, verdict, tag, model, note)`
- `ui_answer_metrics(session_id, message_id, model, thinking_ms, first_card_ms, card_count, overflow_events, ts)`, written automatically when an answer finishes.

No new service, no network, no cost. Confirmation is a short toast, one slot, auto-dismissed. `/ui stats` and `/ui list` open a dismissible panel. History is also readable at Settings › Diagnostics › UI feedback.

Feedback sent as a reply attaches to the message being replied to, not to the last answer (added 2026-12-28).

## Alternatives rejected

- **Thumbs up/down in the transcript.** Rejected: it judges the message, not the rendering, and it adds permanent chrome.
- **A separate feedback service or an external analytics endpoint.** Rejected: no new service, no network, nothing leaves the machine.
- **A command that produces UI.** Rejected as a misreading of the request: `/ui` judges an answer, it does not ask for one.
- **A reply menu entry ("Reply with /ui").** Rejected 2026-12-28: the command is typed, and a menu entry would make it a different feature.

## Consequences

- The capture point has to sit before the model call, which means the gateway pipeline, not the frontend.
- Two questions are still open and block implementation: where exactly the pipeline captures a command, and whether the send path carries the quoted message id that far. See `docs/sdd/intelligent-ui.md` §3.5.
- No code exists yet. This ADR records the design, not a shipped feature.

## Source

- Design message 2026-12-27 23:48 (commands, tables, toast, history page, edge cases).
- Amendment 2026-12-28 18:39: the reply must carry the target message id.
