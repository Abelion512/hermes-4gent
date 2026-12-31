# UI/UX: `/ui` feedback

Status: specification, written 2026-12-29.
Product decisions: `PRD.md`. Behaviour: `SDD.md`. Design language: `docs/uiux/intelligent-ui.md` governs; this file only adds what is specific to feedback.

## 1. Principles

- **It stays out of the transcript.** Feedback is a control, not content. No row, no badge, no permanent chrome. The conversation's height never grows because someone judged an answer.
- **One line in, one line out.** A command that needs a paragraph to explain itself has failed the same test a card does.
- **Monochrome, Apple HIG.** Black and white. Status is carried by the word first, not by colour alone.
- **Touch and pointer are the same feature.** Every control is at least 44x44 pt and reachable with a thumb; the keyboard path is never the only path.
- **Silence is not a state.** Every command answers something, including "nothing to judge".

## 2. The command in the popover

`/ui` appears in the composer's command list next to the built-in commands.

| Element | Content |
|---|---|
| Name | `/ui` |
| Description | Feedback on an Intelligent UI answer |
| Subcommand hints | `ok` · `bad <tag>` · `undo` · `stats` · `list` |
| Tag hints (inside `bad`) | `gambar` · `layout` · `kosong` · `lambat` · `link` |

- Picking a subcommand inserts it into the composer; it does not send. Sending stays one explicit action, so a wrong tag can be corrected before it is written.
- The hint list is the discoverability answer to "I only remember `/ui`": the five subcommands and the five tags are visible without opening a document.
- The popover row uses the same height, type and spacing as every other command row. No icon, no badge, no colour.

## 3. Confirmation

- One line, one slot per session, about 1.5 seconds, then gone. Sending several within two seconds collapses to one line (`feedback sent x3`).
- The line names what was written: `feedback sent · bad/gambar · #3`. The index appears only when the reader gave one.
- Nothing else moves. No scroll jump, no layout shift, no sound.
- A refusal is the same slot with the same weight: `belum ada jawaban untuk dinilai` is a normal answer, not an error state with red styling.

## 4. The list and stats panel

`/ui list` and `/ui stats` open a dismissible panel, not a transcript row.

- **List rows.** One line per judgement: date and time, `verdict/tag`, target (`#3` when given), status, owner, ref, and the note truncated with an ellipsis. Newest first, ten rows.
- **Status is a word, not a dot.** `queued`, `in_progress`, `fixed`, `wontfix` are set in the same type as the rest of the line; `queued` is the only one that also carries a quiet marker, because it is the one that needs work.
- **Ref is a link when it can be one.** A PR number opens the PR; a commit sha copies on click. A row with no ref shows `–`, never an empty space.
- **Stats.** Three short blocks, no chart: per model ok/bad and the bad ratio, per status counts, top three tags. A chart here would be decoration over eleven numbers.
- **Empty states.** `belum ada feedback di sesi ini` for a session with no rows, `belum ada feedback dalam 7 hari` for stats. No illustration, no call to action.
- **Dismissal.** Escape, a tap outside, or the close control. The panel does not trap focus and does not survive a session switch.

## 5. Where the reader types it

- Desktop: the composer, with the popover as a shortcut. Typing the whole command always works.
- Touch: the popover row, then the subcommand, then send. The composer keeps focus and the keyboard stays open.
- A `/ui` command is never sent as a message, so it is never shown to the other side of a conversation and never quoted.

## 6. Status language for agents

The same four words are used in the panel, in `docs/intelligent-ui-lanes.md` and in the PR that closes a row:

| Status | Means | Who sets it |
|---|---|---|
| `queued` | nobody has taken it | the command, on write |
| `in_progress` | an agent has claimed it and is working | the claiming agent, with its owner |
| `fixed` | the PR that answers it merged, `ref` filled | the agent that merged |
| `wontfix` | deliberately not doing it, reason recorded | the owner, per PRD open decision 1 |

## 7. Copy

Short, lowercase, no exclamation marks. Tag values stay Indonesian because they are the reader's own words.

| Key | String |
|---|---|
| confirm ok | `feedback sent · ok` |
| confirm bad | `feedback sent · bad/<tag>` |
| confirm bad with index | `feedback sent · bad/<tag> · #<n>` |
| nothing to judge | `belum ada jawaban untuk dinilai` |
| undo done | `feedback terakhir dihapus` |
| undo refused | `baris terakhir sudah in progress` |
| db unavailable | `state.db tidak tersedia` |
| write failed | `feedback gagal disimpan` |
| note truncated | `catatan dipotong` |
| list empty | `belum ada feedback di sesi ini` |
| stats empty | `belum ada feedback dalam 7 hari` |
| usage | `/ui ok \| /ui bad <tag> [n] [- catatan] \| /ui undo \| /ui stats \| /ui list` |

## 8. Accessibility

- The toast and the panel are announced politely; a refusal is not announced as an alert.
- Status is never carried by colour alone: the word is always present.
- The panel is reachable and dismissible from the keyboard, in reading order, with a visible focus ring that is not a second outline.
- Text at 1440 px stays at the body size used elsewhere in the app; nothing in the panel is below the app's minimum readable size.

## 9. What not to do

- No thumbs up/down in a message, no reply-menu entry, no reaction shortcut.
- No per-answer badge showing a verdict; the transcript does not remember the judgement visually.
- No score, no percentage next to an answer, no "quality" number derived from feedback.
- No modal that blocks the conversation, and no panel that reopens itself after a reload.
