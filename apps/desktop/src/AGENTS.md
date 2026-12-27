# apps/desktop/src/ — backend contract, slash palette, Bot Mode

Applies on top of `apps/desktop/AGENTS.md` (the judgment guide) and the root `AGENTS.md`.
Root TypeScript style rules apply.

## Desktop local execution belongs to the canonical gateway

Electron + React + nanostores (`@assistant-ui/react`) talks JSON-RPC over the existing
`@hermes/shared` client. Normal local primary and pooled launches invoke
`hermes gateway ensure --json`, consume its credential-free endpoint, and authenticate
WebSockets with fresh private control tickets. A primary launch first asks the control socket
(`electron/local-gateway-attach.ts`) and spawns nothing when this Hermes's gateway already runs;
any other answer is `ensure`'s to act on. The app never acquires the gateway PID as
an owned child. Closing, switching or evicting a Desktop connection disconnects the viewer;
only explicit gateway lifecycle commands stop the owner.

Native tickets cross the private preload IPC transiently, are removed from the URL before
WebSocket construction, and are offered as subprotocols. Electron removes Origin only for
an unexpired one-use dial bound to the requesting window. No public dashboard token is
scraped or added to the public connection descriptor. SSH attaches to the remote host's own gateway;
only a remote Hermes without `gateway tickets` gets a private `serve --isolated`
(`electron/ssh-gateway-attach.ts`). A remote failure must never start a local owner.

The gateway `gateway ensure` attaches to is **one multiplexing owner per home**: `HERMES_DESKTOP=1`
is not how the app finds it, and no per-profile `hermes serve --port 0` child is spawned. One
gateway process serves sessions from several homes (`tui_gateway/AGENTS.md` § Profile scope); a
served secondary answers through the multiplexer's control socket (`GatewayEndpoint.control_home`).
Remote connections (SSH, URL+token, Cloud) likewise reach a backend that may serve several
profiles from one process. Every lifecycle/status/settings REST call carries `?profile=`, and every new-session tile records
an owner route; a backend-side scope fix is
probed twice, as the gateway's own launch home and as a secondary served by one process.

Do not work around a missing runtime capability by relabeling GUI sessions as CLI, dropping launch
options, or starting an independent local `serve`. `src/api/canonical-protocol.ts` rewrites title,
archive, branch, rewind, compress and model calls to `session.mutate`: a new option on one must be carried there.

## Slash commands: curated client-side, dispatched to the backend

The backend already provides everything: `commands.catalog` and `complete.slash` include built-ins,
user `quick_commands` AND skill-derived commands, so no new RPC is needed to see skills.
`src/lib/desktop-slash-commands.ts` is the load-bearing file; a command's desktop disposition
(terminal-only / messaging-only / settings-owned / advanced / hidden) is authored ONCE as `desktop=`
on its `CommandDef` in `hermes_cli/commands.py`, and `src/lib/desktop-slash-registry.json`
(regenerate with `scripts/dump_desktop_slash_registry.py`; the Python and vitest drift tests fail
otherwise) is the offline fallback. `isDesktopSlashCommand` gates execution, `isDesktopSlashSuggestion`
gates discovery (both completion paths plus `filterDesktopCommandsCatalog`), and
`isDesktopSlashExtensionCommand` is true for anything not a known built-in.

**Rule:** palette curation hides noise (terminal-only / messaging-only built-ins), NEVER
user-activated extensions; keep `isDesktopSlashExtensionCommand` flowing into both paths. Dispatch
lives in `app/session/hooks/use-prompt-actions/slash.ts` (`runSlash`): desktop-owned built-ins
locally or via `commands.catalog`, everything else `slash.exec` -> `command.dispatch`, and a skill
command resolves to `{type: "skill", message}` submitted as a normal prompt.

Full detail, including the TS-only names and the allow-list history:
`apps/desktop/docs/desktop-slash-palette.md`. Test: from `apps/desktop`,
`pnpm exec vitest run src/lib/desktop-slash-commands.test.ts`.

## Bot Mode (`src/plugins/hermes-bots/`) — one bot = ONE canonical forever-chat, identified by NAME

Each bot is a Hermes **profile**, and the chat's only identity is **(profile, session titled exactly
"Bot Chat")**; the state DB's UNIQUE(title) index makes that pair a registry of at most one row.
Clicking a bot row resolves the registry every time (`session.list {title, include_hidden: true}`,
window-free; hidden rows resolve because canonical chats are always hidden; compression lineages
resolve to the live tip) and creates the row — titled `Bot Chat`, born hidden, kicked off with the
bot's intro — only when there is none, adopting before minting so a concurrent or pre-existing row is
opened, never forked (`set_session_title` silently drops conflicting titles, returning 0 rows, which
is how the 2026-08 infinite fork loop started).

**There is NO session-id pin**, and legacy `ui_meta['hermes-bots'].chat` keys are ignored and dropped
(five hardening waves: #88690, #90732, #90751, the #91791 revert, #92042). **Recency must never win**:
canonical Bot Chats are unconditionally hidden from the Sessions sidebar, so the bot row is the only
door, and side-chats ("New chat with this agent") stay visible and are never the row's target.
Reviewer corollaries: no per-bot session browser; reject any stored session-id pointer as canonical
identity, including "as a fallback tier" or "for verification"; reject recency/visibility/"where the
user left off" as the row's target — such reports are about side-chats and the fix belongs in the
Sessions sidebar hide-sweep. The gateway reports the row as `canonical_session` on `profiles.list`,
so preview identity and click identity are the same row by construction.

Full reasoning, contract-test names and the group-chat contract (offer a control only when the
gateway lists its method, send only what the generated contract declares, never fall back to classic
execution, give a Send's words back only on `admitted: false`):
`apps/desktop/docs/bot-mode-canonical-chat.md`.

## Free tier surfaces (`src/store/free-tier*.ts`, Billing, statusbar chip, onboarding ready screen)

`$freeTierStatus` mirrors `free_tier.status` (pull; refreshed with the status snapshot and after a
sign-in). `deriveBillingView` branches on `billing.free_tier_account` BEFORE `logged_in` (status
`free_tier`: notice + one Sign in, Plan/Model/Connectors summary, no payment or usage rows); the
`logged_out` notice's Sign in opens the same dialog, never a portal link (a link writes no
credential). The sign-in dialog is a single claimed owner (first mount wins, like the real-profile
consent prompt) and its states map 1:1 to the poll route's `status` + `reason`. Copy is the ruled
free-tier copy: never "guest", "anonymous" or "claim" in user-facing text.

Full detail: `apps/desktop/docs/free-tier-surfaces.md`.
