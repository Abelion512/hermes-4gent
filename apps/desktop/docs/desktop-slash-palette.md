# Desktop slash palette: curated client-side, dispatched to the backend

Long form of the slash-command rule in `apps/desktop/src/AGENTS.md`: which file owns the
disposition, how the Python registry stays the single source, and the two gates (execution and
discovery) that must both let extensions through.

The backend already provides everything: `commands.catalog` and `complete.slash` include built-ins,
user `quick_commands` AND skill-derived commands, so no new RPC is needed to see skills.
`src/lib/desktop-slash-commands.ts` is the load-bearing file, and a command's desktop disposition
(terminal-only / messaging-only / settings-owned / advanced / hidden) is authored ONCE as `desktop=`
on its `CommandDef` in `hermes_cli/commands.py`; `src/lib/desktop-slash-registry.json` (regenerate
with `scripts/dump_desktop_slash_registry.py`; the Python and vitest drift tests fail otherwise) is
the offline fallback, and only names the Python registry has never heard of live in
`TS_ONLY_NO_DESKTOP_SURFACE`. `isDesktopSlashCommand` gates execution, `isDesktopSlashSuggestion`
gates discovery (both completion paths plus `filterDesktopCommandsCatalog`), and
`isDesktopSlashExtensionCommand` is true for anything not a known built-in.

**Rule:** palette curation hides noise (terminal-only / messaging-only built-ins), NEVER
user-activated extensions; keep `isDesktopSlashExtensionCommand` flowing into both paths. Dispatch
lives in `app/session/hooks/use-prompt-actions/slash.ts` (`runSlash`): desktop-owned built-ins
locally or via `commands.catalog`, everything else `slash.exec` -> `command.dispatch`, and a skill
command resolves to `{type: "skill", message}` submitted as a normal prompt.

Full detail, including which names are TS-only and why the allow-list once dropped every skill
command: `apps/desktop/docs/desktop-slash-palette-curated-client-side-dispatched-to-the-backend.md`.
Test: from `apps/desktop`, `pnpm exec vitest run src/lib/desktop-slash-commands.test.ts`.
