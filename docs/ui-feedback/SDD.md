# SDD: `/ui` feedback

Status: specification, written 2026-12-29. This PR contains documents only; no code here.
Implements: `PRD.md`. Decisions: `docs/adr/0003-ui-feedback-command.md`. Lane rules: `docs/intelligent-ui-lanes.md`.

## 1. Where it plugs in

`/ui` is captured in `prompt.submit` (`tui_gateway/methods_prompt.py`) before the model turn. The handler in `tui_gateway/ui_feedback.py` returns an RPC reply and writes nothing to the transcript. Precedent for a command that answers without a row: `_typed_stop_phrase_response`.

Why not the gateway command registry: the desktop composer decides client-side, and an unknown `/x` reaches `prompt.submit` as an ordinary message. A gateway-only handler would be invisible on desktop. ADR-0003 §3.5 records the evidence.

State on the base branch: `ok`, `bad <tag>`, `undo`, `stats`, `list` exist; a row carries `verdict`, `tag`, `note`, `model`, `answer_index`, `message_id`. Missing for this spec: `target_index`, `status`, `ref`, `owner`.

## 2. Grammar

```
/ui ok
/ui bad <tag>
/ui bad <tag> <n>
/ui bad <tag> - <note>
/ui bad <tag> <n> - <note>
/ui undo | /ui stats | /ui list
```

Rules:

1. `<tag>` is one of `gambar`, `layout`, `kosong`, `lambat`, `link`. Anything else is not a command body: the reply is the usage line and nothing is written.
2. `<n>` is a positive integer immediately after the tag. `0` and negative numbers are rejected with the usage line.
3. The note starts at the first `" - "` (space, hyphen, space) after the tag or the index. Everything after it is the note, verbatim, dashes included. Leading and trailing whitespace is trimmed.
4. Extra tokens with no `" - "` separator are not a note: the reply is the usage line, so a reader never believes a note was saved when it was not.
5. A note longer than 500 characters is truncated at 500 and the reply says so.
6. `/ui` alone, `/ui bad` alone, or an unknown action answer with the usage line.
7. Matching is case-insensitive on the command and the action; the tag is stored lowercased.

### 2.1 Parse table

| Input | Action | Tag | Index | Note | Written |
|---|---|---|---|---|---|
| `/ui ok` | ok | – | – | – | yes |
| `/ui bad gambar` | bad | gambar | – | – | yes |
| `/ui bad gambar 3` | bad | gambar | 3 | – | yes |
| `/ui bad layout - header nutupin tabel` | bad | layout | – | `header nutupin tabel` | yes |
| `/ui bad gambar 3 - foto ketiga blur - masih kebaca` | bad | gambar | 3 | `foto ketiga blur - masih kebaca` | yes |
| `/ui bad gambar 0` | usage | – | – | – | no |
| `/ui bad warna` | usage | – | – | – | no |
| `/ui bad gambar foto blur` | usage | – | – | – | no (rule 4) |
| `/ui` | usage | – | – | – | no |
| `/ui stats` | stats | – | – | – | no (read only) |

## 3. Data model

One table in the gateway SQLite database (`/data/lang-home/state.db`), extended in place. Additive migration only: no table rewrite, no data loss, no new database.

```sql
CREATE TABLE IF NOT EXISTS ui_feedback (
    id           INTEGER PRIMARY KEY AUTOINCREMENT,
    ts           REAL NOT NULL,
    session_id   TEXT NOT NULL,
    message_id   TEXT,
    answer_index INTEGER,
    verdict      TEXT NOT NULL,              -- 'ok' | 'bad'
    tag          TEXT,                       -- gambar | layout | kosong | lambat | link
    model        TEXT,
    note         TEXT,
    target_index INTEGER,                    -- NEW: the nth rendered item, NULL when unstated
    status       TEXT NOT NULL DEFAULT 'queued',  -- NEW: queued | in_progress | fixed | wontfix
    ref          TEXT,                       -- NEW: PR number, PR URL or commit sha
    owner        TEXT,                       -- NEW: who claimed the row
    updated_ts   REAL                        -- NEW: last status change
);

CREATE INDEX IF NOT EXISTS idx_ui_feedback_session_ts ON ui_feedback (session_id, ts DESC);
CREATE INDEX IF NOT EXISTS idx_ui_feedback_status ON ui_feedback (status, ts DESC);  -- NEW
```

Migration shape: `ALTER TABLE ui_feedback ADD COLUMN ...` per missing column, guarded by a `PRAGMA table_info(ui_feedback)` check, so a database written by the current code upgrades on first open and an upgraded database is not migrated twice. The existing insert names its columns explicitly, so the new columns do not break it.

## 4. Status and ownership

```
queued ──claim──> in_progress ──PR merged──> fixed   (ref required)
   │                   │
   │                   └──release──> queued
   └──reject──> wontfix                              (reason in note or ref)
```

- A row is created `queued`. Nothing else is written by the command.
- Claiming sets `status = in_progress`, `owner`, `updated_ts`. One owner per row.
- `fixed` requires a non-empty `ref`; the update is refused without one.
- `wontfix` requires a reason, stored in `note` (appended, not overwritten) or `ref`.
- `fixed` and `wontfix` are terminal. A reopened row is a new row.
- The reader's own commands never change status: `/ui ok` and `/ui bad` only create rows.

These rules are also written into `docs/intelligent-ui-lanes.md` by the implementation PR, so an agent reading the lane rules sees the obligation without reading this file.

## 5. Command behaviour

| Command | Reply (one line) | Side effect |
|---|---|---|
| `/ui ok` | `feedback sent · ok` | insert row |
| `/ui bad gambar 3 - foto blur` | `feedback sent · bad/gambar · #3` | insert row |
| `/ui undo` | `feedback terakhir dihapus` / `baris terakhir sudah in progress` | delete newest `queued` row of the session |
| `/ui stats` | first line of the summary | none |
| `/ui list` | first row of the list | none |

`/ui list` renders one line per row, newest first, ten rows:

```
29 Des 07:14 · bad/gambar · #3 · queued · –        · foto ketiga blur
29 Des 07:20 · bad/layout · –  · in_progress · agen-ui · header nutupin tabel
28 Des 19:02 · bad/lambat · –  · fixed · #261 · –
```

`/ui stats` keeps the current 7-day window and adds a status block:

```
per model: <model> ok 12 · bad 4 · bad 25%
per status: queued 2 · in_progress 1 · fixed 9 · wontfix 1
tag terbanyak: gambar 3, layout 2, lambat 1
```

Reply language stays as the base branch has it (Indonesian short strings, tag values in Indonesian) because that is the language the reader already sees; the panel labels are specified in `UIUX.md` §7.

## 6. Client registration (discovery only)

One entry in `DESKTOP_COMMAND_SPECS` (`apps/desktop/src/lib/desktop-slash-commands.ts`):

```ts
{
  name: '/ui',
  description: 'Feedback on an Intelligent UI answer',
  argumentMode: 'mixed',
  desktopSubcommands: ['ok', 'bad', 'undo', 'stats', 'list'],
  surface: <the pass-through surface that sends the text to prompt.submit>,
}
```

- No handler logic in the client. The server-side parser in `ui_feedback.py` stays the only parser; the entry exists so the popover can list the command and its subcommands.
- The popover's SKILLS group is filled from installed skills. `/ui` is not a skill, so it belongs in the static command list, not in that group.
- The implementation PR states which surface it used and why (`exec()` reaches `slash.exec`, which does not know `/ui`; the entry needs a surface that forwards the text as a prompt).

## 7. Errors

| Condition | Reply | Row |
|---|---|---|
| `state.db` handle missing | `state.db tidak tersedia` | none |
| Write raises | `feedback gagal disimpan` | none, no partial insert |
| No assistant answer in session | `belum ada jawaban untuk dinilai` | none |
| Unknown tag / bare `/ui` | usage line | none |
| Note over 500 characters | confirmation plus `catatan dipotong` | truncated note |

## 8. Test plan

- Parser: the whole §2.1 table, plus `"/ui ok please"` (accepted, no note), leading and trailing whitespace, non-string input, and an uppercase tag.
- Migration: open a database with the old table, assert the four new columns exist, assert old rows read as `queued` with empty `ref`, and assert a second open does not re-run the migration.
- Status rules: `fixed` without `ref` is refused; `in_progress` sets `owner`; `/ui undo` refuses a non-`queued` newest row.
- Target: reply wins over last answer; no reply falls back to the last answer; no answer writes nothing.
- Rendering: `list` shows status and ref; `stats` counts per status within the 7-day window.
- No-regression: `/ui ok` still writes one row and one line, and the transcript stays untouched.

## 9. Files this spec will touch (not in this PR)

`tui_gateway/ui_feedback.py`, `persistence/sqlite/_schema_ddl.py` plus its migration, `apps/desktop/src/lib/desktop-slash-commands.ts`, `docs/intelligent-ui-lanes.md` (the ownership rule), `docs/adr/0004-ui-feedback-status.md`, `tests/tui_gateway/test_ui_feedback.py`, and this folder.

## 10. Out of scope

Cross-device sync, notifications, waking an agent from a row, and any automatic fix.
