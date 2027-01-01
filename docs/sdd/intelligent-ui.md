# SDD: Intelligent UI

Status: draft, written 2026-12-28 from the code on `feat/openui-lang-chat`, the open branches `fix/openui-renderer-tolerant` (PR #41) and `feat/openui-map-program-reader` (PR #42), and the decisions recorded in `docs/prd/intelligent-ui.md` and `docs/adr/`. Terms: `docs/glossary.md`. Design rules: `docs/uiux/intelligent-ui.md`.

Read this before touching anything under `apps/desktop/src/openui/`.

## 1. Surfaces

| Surface | State | Where | Notes |
|---|---|---|---|
| Transcript directive `::intelligentui` (alias `::openui`) | exists | `apps/desktop/src/openui/openui-native.tsx` | Claimed by the core at `NATIVE_OPENUI_ORDER` (-1). Nothing may take it over |
| Transcript directive `::ui` (general card) | exists | same | Claimed last, at `NATIVE_UI_ORDER` (100), so a plugin with its own card design wins |
| OpenUI Lang program in an answer | exists | `lang-surface.tsx`, `lang-program.ts`, `lang-library.tsx` | The current main path in `visual` mode |
| Intelligent UI map | exists | `intelligent-ui-map.tsx` (+ helpers, css) | Rewritten on the tree verified on the 9160 build (PR #42) |
| Intelligent UI surface from the package | exists | `intelligent-ui-surface.tsx` | Lazy: `loadIntelligentUiSurface` reaches the package, so a flag-off app never downloads it |
| `::ui` chat card as a Lang program | exists | `openui-chat.ts`, `openui-chat-surface.tsx` | Reads the directive's attributes and writes the library program |
| Appearance "Chat mode" setting | exists | `apps/desktop/src/store/ui-mode.ts`, `app/settings/appearance-settings.tsx` | `default` \| `visual`, persisted under `hermes.desktop.ui-mode.v1` |
| Feedback channel `/ui` | exists | `tui_gateway/ui_feedback.py`, captured in `prompt.submit`; see §3 | Designed 2026-12-27 23:48, extended with the item index, the note and the status |
| Diagnostics page for feedback | planned, no code | Settings › Diagnostics › UI feedback | Same tables as `/ui` |

## 2. Renderer contract

### 2.1 The door and the mode

Two switches exist and they are not the same thing.

- `openuiEnabled()` (`apps/desktop/src/openui/openui-surface.tsx`) reads the address bar: `?openui=1` in the query string or the hash. Opt-in only. It decides whether the core claims the transcript directives at all (`apps/desktop/src/app/contrib/controller.tsx`).
- `$uiMode` (`apps/desktop/src/store/ui-mode.ts`) is the persisted appearance setting, `default` or `visual`. It decides how an answer is drawn and what the model is told.

A change that reads one and writes the other is a bug. The setting is the product switch; the address bar is the pre-setting door kept for parity.

### 2.2 The library

`lang-library.tsx` registers the published `@openuidev/intelligent-ui-library` (52 primitives, 59 `@functions`) and then only what this app alone can do: `SearchImage` for photos, the map, and `CopyToClipboard`. Nothing re-implements a component the package ships. The app-level additions must be registered on the transcript path too, because the renderer drops an unknown component silently.

### 2.3 What the model is told

Three notes exist. Only one is active per turn, and a message that starts with `/` gets none of them, because the slash parser owns that text.

| Note | File | When | Purpose |
|---|---|---|---|
| Directive emission note | `openui-emission.ts` (`OPENUI_EMISSION_NOTE`) | `openuiEnabled()` | Tells the model it may answer with `::intelligentui{...}` for a choice |
| Lang emission note | `lang-emission.ts` (`OPENUI_LANG_EMISSION_NOTE`) | `uiModeIsVisual()` | Appends the generated library prompt (`lang-system-prompt.ts`, written by `scripts/gen-openui-prompt.mjs`) so the answer is a program |
| Lang suppression note | `lang-emission.ts` (`OPENUI_LANG_SUPPRESSION_NOTE`) | mode is not visual | Tells the model to answer in prose. Added in PR #41 |

All three ride the composer middleware chain, so the transcript keeps the words the reader typed and only the model sees the instruction.

### 2.4 When the program cannot be drawn

Three fallbacks, in this order:

1. **Cannot parse or cannot draw.** `LangProgramNotice` (in `lang-surface.tsx`, PR #42) says so in one line, and the answer's own words stay under it.
2. **Program in `default` mode.** `markdown-text.tsx` renders the program text as text instead of drawing it.
3. **Program that opens a bracket and closes it lines later.** The reader is `lang-program.ts` (`programText`, `programAttempt`, `looksLikeProgram`, `renderableProgram`), which counts bracket depth rather than matching a single-line shape (PR #42). Without it such an answer was treated as prose.

No path may render nothing. That is the rule PR #41 fixes at the source: the handler no longer returns early when the mode is not visual.

### 2.5 Interaction

Interaction inside a program stays local: a slider or a checkbox changes the program's own state, no model call. Only three things leave the program: `@ToAssistant` (starts a turn), `@OpenUrl` (opens a link), and `CopyToClipboard`.

## 3. Feedback channel: `/ui`

Design decided 2026-12-27 23:48, amended 2026-12-28: it is a channel for judging the rendered answer, not a command that produces UI, and it must work from a reply.

### 3.1 Command shape

| Command | Effect |
|---|---|
| `/ui ok` | Records `verdict = ok` for the assistant answer being judged |
| `/ui bad gambar` \| `layout` \| `kosong` \| `lambat` \| `link` | Records `verdict = bad` plus that tag |
| `/ui bad <tag> <n>` | The same, and `target_index = n` names the `n`th rendered item (1-based) |
| `/ui bad <tag> <n> - <note>` | The same, and `note` holds the reader's words after the first `" - "` (500 characters, then it is cut and the reply says so) |
| `/ui undo` | Deletes the last feedback row |
| `/ui stats` | 7 day summary: per model ok/bad counts, bad ratio, top three tags |
| `/ui list` | The last 10 rows: when, `verdict/tag`, `#n`, status, owner or ref, note |

Capture happens in the message pipeline before the model is called, so a `/ui` command never becomes a message in the transcript and never reaches the model.

The target answer is the last assistant answer of that session, unless the command arrives as a reply, in which case it is the message being replied to (added 2026-12-28).

### 3.2 Storage

The existing gateway SQLite database (`/data/lang-home/state.db`). Two tables. No new service, no network, nothing leaves the machine.

```sql
ui_feedback(
  id INTEGER PRIMARY KEY,
  ts REAL,
  session_id TEXT,
  message_id TEXT,
  answer_index INTEGER,
  verdict TEXT,          -- 'ok' | 'bad'
  tag TEXT NULL,         -- gambar | layout | kosong | lambat | link, NULL for ok
  model TEXT,
  note TEXT NULL,
  target_index INTEGER NULL,   -- the nth rendered item of that answer, 1-based
  status TEXT NOT NULL DEFAULT 'queued',  -- queued | in_progress | fixed | wontfix
  ref TEXT NULL,               -- PR number, PR URL or commit sha that fixed it
  owner TEXT NULL,             -- the agent that claimed it
  updated_ts REAL NULL         -- the last status change
)

ui_answer_metrics(
  session_id TEXT,
  message_id TEXT,
  model TEXT,
  thinking_ms INTEGER,
  first_card_ms INTEGER,
  card_count INTEGER,
  overflow_events INTEGER,
  ts REAL
)
```

The four status columns are added by the reconciler on the next writable open, so a store written before them upgrades in place (`tests/persistence_sqlite/gateway/test_ui_feedback_columns.py`). A row is written `queued`; `FeedbackRepository.update_status` is the lane agent's verb (`in_progress` with an owner, `fixed` with a ref, `wontfix` with the reason in the ref, and a release back to `queued` by its owner). The reader's command never moves a row past `queued`, and `/ui undo` only takes back a row nobody has claimed.

`ui_answer_metrics` is written by the pipeline when an answer finishes, not by a command. One row per answer, upsert on `(session_id, message_id)`. Automatic metrics keep working even if nobody ever types `/ui`.

### 3.3 Confirmation and history

- `/ui ok` and `/ui bad <tag>` show one short toast ("feedback sent · bad/gambar"), one slot per session, gone in about 1.5 seconds. Sending several within two seconds collapses to one line ("feedback sent ×3").
- `/ui stats` and `/ui list` open a dismissible panel, not a transcript row.
- Nothing permanent is added to the transcript, and the conversation's height does not grow.
- History is readable again in two places: the two commands above, and a permanent list at Settings › Diagnostics › UI feedback (a sortable table over the same tables, rows clickable to open the session). It reads through the existing `/api/sessions` pattern; it is not a new dashboard.

### 3.4 Edge cases

- No assistant answer yet in the session: nothing is written, the toast says there is nothing to judge.
- The last message in the session is from the user (model has not answered): same as above.
- Feedback is never attached to an answer from another session.

### 3.5 Where it plugs in (answered 2026-12-28 from the code)

Two entry paths exist, and only one of them captures a slash command before the model today.

**Messaging gateway.** `MessageEvent` (`gateway/platforms/event.py`) exposes `is_command()` (line 435), `get_command()` (line 439) and `get_command_args()` (line 447); `_command_text()` (line 420) strips Desktop attachment refs first. Dispatch lives in the inbound mixin `gateway/run_inbound.py`: `_hm_resolve_command` (line 901) resolves the name against `COMMAND_REGISTRY`, `_hm_dispatch_canonical_command` (line 1082) runs the handler, `_hm_dispatch_idle_commands` (line 1245) covers the idle-only set. All of it runs before `gateway/run_turn_runner.py` builds the model input, so a command there never becomes a message.

**Desktop and TUI.** `prompt.submit` (`tui_gateway/methods_prompt.py:881`) has no slash branch at all: the file contains no `startswith("/")` and no slash dispatch. The desktop decides client-side in `apps/desktop/src/app/session/hooks/use-prompt-actions/slash.ts` and calls `slash.exec` (`tui_gateway/methods_tools.py:1064`) or `command.dispatch` (`methods_tools.py:1011`). An unknown `/x` typed in the desktop composer therefore reaches `prompt.submit` as an ordinary message.

**A command can answer without a transcript row at that point.** The precedent sits in the same handler: `_typed_stop_phrase_response(rid, text, sid)` (`tui_gateway/methods_prompt.py:274`) runs near the top of `prompt.submit`, before the session claim, returns `_ok(rid, {"voice_stopped": True})`, and writes no user row and no turn. `/ui` needs exactly that shape: consume the text, answer the RPC, touch only `state.db`.

**Where `/ui` should be captured.** Two options; the choice is Abelion's:

1. In `prompt.submit`, next to `_typed_stop_phrase_response`, before `_sess_nowait` and the busy claim. Covers every client that submits through the RPC, and keeps the logic server-side.
2. In the desktop, as a row in `DESKTOP_COMMAND_SPECS` plus an `actionHandlers` entry in `slash.ts`, calling a new RPC. Keeps the desktop pattern, but every other client needs its own copy.

The messaging path needs its own handler either way, if `/ui` is meant to work there.

### 3.6 The quoted message id (answered 2026-12-28)

The chain is intact today, and it is not a new wire field.

1. Composer: `apps/desktop/src/app/session/hooks/use-prompt-actions/submit.ts:1465` adds `reply_to: replyToWire(options.replyTo)` to the `prompt.submit` params (line 960 for the queued path). `replyToWire` lives in `@/store/reply-target`.
2. RPC: `tui_gateway/methods_prompt.py:889-896` runs `reply_to = normalize_reply_to(params.get("reply_to"))` and stores it as `display_metadata["reply_to"]`.
3. Shape: `agent/reply_quote.py:normalize_reply_to` keeps `author`, `excerpt` (2000 chars), `message_id` (256 chars) and `row_id`. It returns `None` unless there is an excerpt and at least one of `message_id` or `row_id`.
4. Model input: `tui_gateway/prompt_turn.py:835-836` applies `with_reply_context(run_message, display_metadata["reply_to"])`, which prepends the `[Reply context]` note to the model message only. `persist_run_message`, captured just before, is what is stored, so the row keeps the words the user typed.

So a `/ui` captured inside `prompt.submit` can read `params["reply_to"]["message_id"]`, or `row_id` when the client sent only that. Three things to respect:

- **Do not require the excerpt.** `normalize_reply_to` drops the whole object when `excerpt` is missing or empty, so a client that sends an id without an excerpt loses the target.
- **Treat a missing `reply_to` as "the last answer", not as an error.** The desktop retries without the field when a backend refuses it (`utils.ts:998-1028`); both ends are the same build today, so it does not bite yet.
- **The messaging side uses different names:** `MessageEvent.reply_to_message_id`, `reply_to_text`, `reply_to_author_id`, `reply_to_author_name`, `reply_to_is_own_message` (`gateway/platforms/event.py:136-140`, returned by `reply_context()` at line 346).

### 3.7 Registration

The capture point chosen in §3.5 is `prompt.submit`, so the composer has to be able to offer the command without exec'ing it:

- `CommandDef("ui", …)` in `hermes_cli/commands.py` gives the command its description and its five subcommands, which is what the popover and `complete.slash` read. `scripts/dump_desktop_slash_registry.py` regenerates the desktop's offline copy.
- A row in `DESKTOP_COMMAND_SPECS` (`apps/desktop/src/lib/desktop-slash-commands.ts`) with the `prompt` surface, which is the pass-through this spec asks for: the typed line goes to `prompt.submit` and only its one-line reply comes back.
- The `prompt` case in `slash.ts` posts it with the composer's reply target and shows the reply as a toast, so no bubble and no system line enter the transcript.

No gateway slash handler exists, and none is needed on the desktop path: a messaging surface would need its own (§3.5).

## 4. File map

| Concern | Files |
|---|---|
| Door and mode | `openui/openui-surface.tsx`, `store/ui-mode.ts` |
| Directive claims and precedence | `openui/openui-native.tsx`, `app/contrib/controller.tsx` |
| Library registration | `openui/lang-library.tsx`, `openui/intelligent-ui-gallery-programs.ts` |
| Program reading | `openui/lang-program.ts`, `openui/lang-escapes.ts` |
| Drawing a program | `openui/lang-surface.tsx`, `openui/lang-theme.ts`, `openui/lang-theme-scope.css`, `openui/lang-theme-card-set.css` |
| Map | `openui/intelligent-ui-map.tsx`, `openui/intelligent-ui-map-helpers.ts`, `openui/intelligent-ui-map.css` |
| Package surface | `openui/intelligent-ui-surface.tsx`, `openui/intelligent-ui-extensions.tsx` |
| `::ui` card program | `openui/openui-chat.ts`, `openui/openui-chat-surface.tsx` |
| Notes to the model | `openui/openui-emission.ts`, `openui/lang-emission.ts`, `openui/lang-system-prompt.ts` (generated) |
| Transcript fallback | `components/assistant-ui/markdown-text.tsx`, `components/assistant-ui/thread/visual-message.tsx` |
| Settings | `app/settings/appearance-settings.tsx`, `app/settings/settings-manifest.ts`, `store/ui-mode-usage.ts` |

## 5. How to add a surface

1. Decide which lane it belongs to, and what the reader sees in `default`. If the answer is "nothing", stop: that breaks the never-empty rule.
2. Read the program through `lang-program.ts`. Do not add a second detector.
3. Register any component the program may ask for in `lang-library.tsx`, or the renderer will drop it silently.
4. If the model must be told something new, add it to the note for the lane, not to the user's text. A leading `/` message is never touched.
5. Prove it on a real build with a plain prompt, not with a prompt that names the card.
6. Add the path to §4 of this document in the same change.
