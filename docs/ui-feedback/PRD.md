# PRD: `/ui` feedback for Intelligent UI

Status: draft for review, written 2026-12-29.
Owner of product decisions: Abelion. Implementation: the agent team.
Companions: `SDD.md` (how it is built), `UIUX.md` (how it looks and reads), `USER-FLOW.md` (who hands what to whom), `docs/adr/0003-ui-feedback-command.md` (the original decision), `docs/intelligent-ui-lanes.md` (the binding lane rules).

## 1. Problem

An Intelligent UI answer is read as a picture, and the reader's judgement of that picture is lost. A wrong image, a cramped layout, an empty card, a slow render or a dead link is noticed once and never recorded, so the next answer repeats the mistake and the agent that could fix it never hears about it.

ADR-0003 designed `/ui` as a feedback channel and the base branch implements the first half of it: `ok`, `bad <tag>`, `undo`, `stats`, `list`, one row per judgement in the gateway `state.db`. Three things are still missing, and they are why this document exists:

- a row cannot say **which** item was wrong when an answer shows five images;
- a row cannot carry a **note**, so "bad gambar" is all anyone gets;
- a row has **no status and no owner**, so nobody can tell a queued complaint from a fixed one, and no agent is accountable for closing it.

## 2. Who it is for

1. Abelion, reading visual answers on the desktop app and on a phone.
2. The agent working the Intelligent UI lane, which needs a queue it can claim, work and close.
3. Anyone who reads the same transcript later: feedback never becomes a message, so the transcript stays clean for them.

## 3. What it is

`/ui` is the feedback channel for the visual lane. It records one judgement about one answer, in one row, and answers in one line. It is not a command that produces UI, and it never asks the model for a card.

## 4. Command surface

| Command | Meaning | Written |
|---|---|---|
| `/ui ok` | this answer was good | `verdict = ok` |
| `/ui bad <tag>` | this answer was bad, for this reason | `verdict = bad`, `tag` |
| `/ui bad <tag> <n>` | bad, and the `n`th rendered item is the problem | + `target_index = n` |
| `/ui bad <tag> <n> - <note>` | the same, with a free-text note | + `note` |
| `/ui undo` | remove the last row of this session | deletes one row |
| `/ui stats` | 7-day summary by model and by status | reads only |
| `/ui list` | the last rows with status and reference | reads only |

Tags: `gambar`, `layout`, `kosong`, `lambat`, `link`. They are data values, not UI copy, and are not translated.

## 5. Requirements

| # | Requirement | Level |
|---|---|---|
| R1 | A `/ui` command never becomes a transcript row and never reaches the model. The reply is one line. | must |
| R2 | Target: the message the command replies to if there is one, otherwise the session's last assistant answer. No answer at all means nothing is written and the reader is told. | must |
| R3 | `n` is optional, 1-based, and names the `n`th rendered item of the answer (the 3rd of 5 images). | must |
| R4 | The note is optional free text after `" - "`, stored whole, and may itself contain dashes. | must |
| R5 | Every row has a status: `queued`, `in_progress`, `fixed`, `wontfix`. Default `queued`. | must |
| R6 | Every row has a `ref` field for a PR number, PR URL or commit sha. It is empty until the row is fixed. | must |
| R7 | The agent that takes a row sets `in_progress` and its owner. It sets `fixed` only after its PR merges, with `ref` filled. | must |
| R8 | `/ui list` shows status and ref per row; `/ui stats` counts rows per status. | must |
| R9 | `/ui` is discoverable: it appears in the composer's command list with a one-line description and its five subcommands as hints. | must |
| R10 | It works on the desktop app and on a touch screen, and stays typeable without the popover. | must |
| R11 | Storage is the existing gateway `state.db`. No new service, no network, nothing leaves the machine. | must |
| R12 | A bare `/ui`, an unknown tag or an unknown action answers with the usage line and writes nothing. | must |
| R13 | `/ui undo` removes only the last row of this session, and only while it is still `queued`. | should |
| R14 | A row's status change is visible in the next `/ui list` in the same session, with no reload. | should |

## 6. Non-goals

- Not a command that asks for UI. It judges an answer; it does not request a card.
- Not a control inside the transcript: no thumbs, no reply-menu entry, no chrome on a message.
- Not analytics and not a model score. No external endpoint, no telemetry.
- Not a new dashboard. `list`, `stats` and Settings read the same table.
- Not an automatic pipeline: a row does not wake an agent, and nothing is fixed without a person's work.
- Not a cross-device sync feature. One machine's `state.db` is the scope of this version.

## 7. Success criteria

- A row typed today is still readable next week with its status, owner and ref.
- An agent can answer "what is queued" from `/ui list` without reading the transcript.
- Zero transcript rows and zero model calls from any `/ui` command.
- Feedback about the third of five images names the third image.

## 8. Open decisions

These are Abelion's to settle; the rest of the set is written and does not depend on them.

1. **`wontfix`.** Who may set it: the reader only, an agent with a reason, or both?
2. **Claiming.** Is a status enough, or does a row need a claim with a lease so two agents cannot take the same row?
3. **`n`.** Does it count images only, or every rendered item of that tag's kind (cards, rows, chart series)?
4. **Visibility.** Is `list`/`stats` per session (as the code is today) or per machine across sessions?
5. **The note.** Free text only, or may it hold a path or a screenshot reference? Is there a length cap the reader can see?
