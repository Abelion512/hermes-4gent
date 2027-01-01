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

## Where it plugs in (answered 2026-12-28 from the code)

- **Messaging gateway captures commands already.** `MessageEvent.is_command()` / `get_command()` / `get_command_args()` (`gateway/platforms/event.py:435-451`) with the dispatch in `gateway/run_inbound.py` (`_hm_resolve_command` line 901, `_hm_dispatch_canonical_command` line 1082, `_hm_dispatch_idle_commands` line 1245), all before `gateway/run_turn_runner.py` builds the model input.
- **The desktop path does not.** `prompt.submit` (`tui_gateway/methods_prompt.py:881`) has no slash branch; the desktop decides client-side in `slash.ts` and calls `slash.exec` or `command.dispatch`. An unknown `/x` becomes an ordinary message.
- **A command can answer without a transcript row.** Precedent: `_typed_stop_phrase_response` (`tui_gateway/methods_prompt.py:274`), called before the session claim, returns an RPC reply and writes nothing. That is the shape `/ui` needs.
- **The quoted message id already travels.** The composer sends `reply_to` (`submit.ts:1465`), `prompt.submit` normalises it (`methods_prompt.py:889-896`), `agent/reply_quote.py` keeps `author`, `excerpt`, `message_id`, `row_id`, and `prompt_turn.py:835-836` frames the quote onto the model input only. A `/ui` captured in `prompt.submit` can read `params["reply_to"]["message_id"]`. Do not require the excerpt: `normalize_reply_to` drops the whole object without one.
- Full detail, with line numbers and the three caveats: `docs/sdd/intelligent-ui.md` §3.5 to §3.6.

## Consequences

- The capture point has to sit before the model call, which means the gateway pipeline, not the frontend.
- Two options for the desktop are open and the choice is Abelion's: capture inside `prompt.submit` (covers every client, server-side) or add a desktop command row and an action handler (keeps the desktop pattern, needs a copy per client).
- The messaging path needs its own handler if `/ui` should work there.
- Code exists: `tui_gateway/ui_feedback.py` (the command), `persistence/gateway/feedback.py` and `persistence/sqlite/gateway/feedback.py` (the rows), and the `/ui` entry in `hermes_cli/commands.py` plus `apps/desktop/src/lib/desktop-slash-commands.ts` (discovery). The half this ADR's PRD named (which item, a note, a status with an owner) landed in a follow-up PR into `feat/openui-lang-chat`, not on `main`.

## Source

- Design message 2026-12-27 23:48 (commands, tables, toast, history page, edge cases).
- Amendment 2026-12-28 18:39: the reply must carry the target message id.
