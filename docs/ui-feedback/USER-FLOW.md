# User flow: `/ui` feedback

Status: specification, written 2026-12-29.
Companions: `PRD.md`, `SDD.md`, `UIUX.md`.

The diagram is the source of truth for the steps, the branches and the handoffs. It is generated from [`user-flow.workflow.json`](user-flow.workflow.json) with **Archify 3.5.0** (workflow diagram, `quality_profile: showcase`); the committed image is [`user-flow.svg`](user-flow.svg), rendered from the same source.

The interactive Archify page (`finalize ... user-flow.html`, 860 KiB) is not committed: `scripts/ci/check_blob_size.py` rejects any new blob over 500 KiB, and the allowlist route needs a core review. Generate it locally when the interactive view is wanted:

```
node archify/bin/archify.mjs finalize workflow docs/ui-feedback/user-flow.workflow.json "$TMPDIR/user-flow.html" --quality showcase
node archify/bin/archify.mjs export-svg workflow docs/ui-feedback/user-flow.workflow.json docs/ui-feedback/user-flow.svg --theme light
```

## 1. Actors

| Actor | Surface | Owns |
|---|---|---|
| Reader | desktop app or touch screen | types the judgement, sees the one-line reply |
| Gateway | `prompt.submit` in `tui_gateway` | parsing, target resolution, writing the row |
| `state.db` | gateway SQLite | the row, its status, its ref |
| UI work lane agent | the agent working Intelligent UI | claims the row, ships the fix, closes it |
| Exceptions lane | the same surfaces | the three ways the command ends without a row |

## 2. The happy path

| # | Step | Actor | Hands off |
|---|---|---|---|
| 1 | `/ui` is listed in the composer's command list with its five subcommands | reader surface | the reader picks it, or types it |
| 2 | The reader sends `/ui bad gambar 3 - foto blur` | reader | the text to `prompt.submit` |
| 3 | The gateway parses it and checks the tag against the five | gateway | the parsed command |
| 4 | The target is resolved: the replied-to message if there is one, else the session's last answer | gateway | the target message id and index |
| 5 | One row is written: `verdict = bad`, `tag = gambar`, `target_index = 3`, `note`, `status = queued` | `state.db` | the row, to the work lane |
| 6 | The reader gets one line back: `feedback sent · bad/gambar · #3` | reader surface | nothing; the transcript does not change |
| 7 | An agent working the lane claims the row: `status = in_progress`, `owner` set | work lane | the row, back to `state.db` |
| 8 | The fix ships. When its PR merges the row becomes `fixed`, with `ref` set to the PR number or the commit | work lane | the closed row, visible in the next `/ui list` |

Steps 1 to 6 happen in the reader's session and take one command. Steps 7 and 8 happen later, in a different session, with no notification and no automatic wake: the queue is read, not pushed.

## 3. Branches

| Branch | Trigger | Outcome |
|---|---|---|
| Unknown tag | `bad warna`, or a bare `/ui` | usage line, nothing written |
| Nothing to judge | no reply and no assistant answer in the session | `belum ada jawaban untuk dinilai`, nothing written |
| No `state.db` handle | the gateway has no database for this session | `state.db tidak tersedia`, nothing written |
| Undo | `/ui undo` while the newest row is still `queued` | that row is deleted |
| Undo refused | `/ui undo` while the newest row is `in_progress` or later | `baris terakhir sudah in progress`, nothing deleted |
| Won't fix | the owner decides not to do it | `wontfix`, with the reason in the note or the ref |

## 4. Handoffs that matter

- **Reader to gateway.** The command is captured before the model turn, so the model never sees it and the transcript never shows it.
- **Gateway to `state.db`.** One insert, one row, no partial write. A failed write leaves no row and answers with a failure line.
- **`state.db` to the work lane.** This is the handoff that used to be missing: the row is the queue. It is read by `/ui list` or the Settings list, claimed by an agent, and closed only by a merge.
- **Work lane back to the reader.** Nothing is pushed back. The reader sees the result in the next `/ui list`, and the row's `ref` is the proof that a fix exists.

## 5. What the flow deliberately leaves out

- No notification, no badge and no counter on the reader's side.
- No automatic agent wake from a new row; the lane agent reads the queue when it works the lane.
- No fix without a PR: `fixed` requires a `ref`, so a row cannot be closed on a claim.
