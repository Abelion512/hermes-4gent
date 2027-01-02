# Progress: Intelligent UI

As of 2026-12-28 evening WIB. Evidence only; anything without a pointer is not claimed here.

Repository: `Abelion512/hermes-4gent`. Base branch for this work: `feat/openui-lang-chat` (head `67761c4ba` at the time of writing).

## Proven

| What | Evidence |
|---|---|
| The transcript directive path exists and is opt-in | `apps/desktop/src/openui/openui-native.tsx` (claims `::intelligentui` at -1, `::ui` at 100), registered from `app/contrib/controller.tsx` only when `openuiEnabled()` |
| The mode is a persisted appearance setting | `store/ui-mode.ts` (`hermes.desktop.ui-mode.v1`), row in `app/settings/settings-manifest.ts`, control in `app/settings/appearance-settings.tsx` |
| Visual mode drew answers on a real build (9160) | build tree head `cb8693f13`, manifest taken 2026-12-28T10:14:21Z; `localStorage hermes.desktop.ui-mode.v1 = "visual"` read back from that build; session checks reported 2026-12-28 08:46 and 09:5x |
| Programs are read by bracket depth | PR #42 commit `818c7eccf`, `apps/desktop/src/openui/lang-program.ts` |
| The map matches the 9160 tree byte for byte | PR #42 commit `818c7eccf`; each of the five files compared by md5 against the files supplied from the 9160 build |
| `/ui` judges one answer and writes one row, never a transcript row | `tui_gateway/ui_feedback.py` (captured in `prompt.submit`), `persistence/gateway/feedback.py` + `persistence/sqlite/gateway/feedback.py` (the row), `tests/tui_gateway/test_ui_feedback.py`, `tests/contracts/gateway/test_feedback_contract.py` |
| The composer lists `/ui` with its five subcommands and sends it as a prompt | `hermes_cli/commands.py` (`ui`), `apps/desktop/src/lib/desktop-slash-commands.ts` (the `prompt` surface), `apps/desktop/src/app/session/hooks/use-prompt-actions/slash.ts` |
| An older `state.db` gains the item index, status, owner and ref in place | `persistence/sqlite/_schema_ddl.py`, `tests/persistence_sqlite/gateway/test_ui_feedback_columns.py` |
| An answer no longer returns empty when the mode is not visual | PR #41 commits `dd31c2ea7` (`lang-emission.ts`), `af30950dd` (`markdown-text.tsx`) |
| The emission contribution is registered without `?openui=1` | PR #41 commit `c035c5dd1` (`app/contrib/controller.tsx`) |
| Our UI suites pass on the combined branches | https://github.com/Abelion512/hermes-4gent/actions/runs/52240065183 at `b2f17a364`: ui 1/2, ui 2/2, ui-node, desktop:all |

## Open

| PR | Branch | State | What it carries |
|---|---|---|---|
| #41 | `fix/openui-renderer-tolerant` | open, not draft, base `feat/openui-lang-chat` | Tolerant renderer: emission and suppression notes, text fallback, controller registration, removal of the branch-only artifact workflow |
| #42 | `feat/openui-map-program-reader` | open, draft | Bracket-depth reader, map rewrite on the 9160 tree, 5 files |
| #24 | `feat/disable-broken-dictation` | open, draft, unrelated | Composer dictation controls; held |

## Not proven

- The reds left on run 52240065183 are inherited from the base branch, not caused by this work: `check:test:desktop:platforms`, the i18n keys check, and a typecheck error in `apps/desktop/src/openui/intelligent-ui-surface.tsx` at lines 73 and 154 (outside the PR #41 diff). They are named here so nobody reads that run as fully green.
- The Settings › Diagnostics › UI feedback page has no code. The rows it would list are written and readable through `/ui list`; only the page is missing.
- The 35-prompt corpus is in `docs/testing/intelligent-ui.md` §3 but has not been run on any build yet.

## Held on purpose

- Merging. No PR in this area is merged, and none will be without Abelion's word.
- The diagnostics page (`docs/sdd/intelligent-ui.md` §3.3).
- Anything outside the chat area (sidebar, composer, settings) and the TUI.

## Next

In order, and each one waits for the one before it:

1. Land PR #41 and #42 (waiting on Abelion). Nothing in the feedback channel starts before the renderer is stable.
2. Land the `/ui` follow-up (a PR into `feat/openui-lang-chat`): the item index, the note, the status with an owner and a ref, and the composer entry. The command, the tables and the one-line reply already exist on that branch.
3. Then the Settings › Diagnostics › UI feedback page.
4. Run the 35-prompt corpus (`docs/testing/intelligent-ui.md` §3) and the worst-case matrix (§5) on the merged renderer.

## Blocked

- Nothing in the feedback channel: it is captured in `prompt.submit`, which is what `docs/sdd/intelligent-ui.md` §3.5 recommended.
- The corpus run, until the renderer PRs are merged and a build carries both.
