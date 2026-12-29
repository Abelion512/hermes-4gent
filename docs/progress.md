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
- `/ui` has no code. Nothing in `hermes_cli/commands.py` (`COMMAND_REGISTRY`, 91 commands) or `apps/desktop/src/lib/desktop-slash-commands.ts` (`DESKTOP_COMMAND_SPECS`) defines it, and no `/ui` command string appears in either branch. It is a design, recorded in `docs/sdd/intelligent-ui.md` §3.
- The 35-prompt corpus is in `docs/testing/intelligent-ui.md` §3 but has not been run on any build yet.

## Held on purpose

- Merging. No PR in this area is merged, and none will be without Abelion's word.
- The feedback channel and the diagnostics page, until the capture point for `/ui` is chosen (`docs/sdd/intelligent-ui.md` §3.5).
- Anything outside the chat area (sidebar, composer, settings) and the TUI.

## Next

In order, and each one waits for the one before it:

1. Land PR #41 and #42 (waiting on Abelion). Nothing in the feedback channel starts before the renderer is stable.
2. Pick where `/ui` is captured: inside `prompt.submit` (server-side, covers every client) or as a desktop command row (per client). Both are described in `docs/sdd/intelligent-ui.md` §3.5, and the two questions that used to block this are answered in §3.5 and §3.6.
3. Then `/ui`: a `CommandDef`, a handler, the two tables in `state.db`, and the toast.
4. Then the Settings › Diagnostics › UI feedback page.
5. Run the 35-prompt corpus (`docs/testing/intelligent-ui.md` §3) and the worst-case matrix (§5) on the merged renderer.

## Blocked

- `/ui` implementation, until the capture point is chosen (see Next, item 2).
- The corpus run, until the renderer PRs are merged and a build carries both.
