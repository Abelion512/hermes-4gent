# Bot Mode: one canonical forever-chat per bot

Long form of the Bot Mode rule in `apps/desktop/src/AGENTS.md`. The invariant regressed repeatedly
and cost users conversation history each time, so the reasoning, the rejected designs and the
contract tests are kept here in full; `AGENTS.md` keeps the rule and points at this page.

Each bot is a Hermes **profile** with a persistent identity. This invariant regressed repeatedly,
cost users conversation history each time, and is not open for re-litigation in a routine PR.

The chat's only identity is **(profile, session titled exactly "Bot Chat")**; the state DB's
UNIQUE(title) index makes that pair a registry of at most one row. Clicking a bot row:
1. **Resolve the registry, every time:** `session.list {title, include_hidden: true}` (indexed,
   window-free; hidden rows resolve because canonical chats are always hidden; compression lineages
   resolve to the live tip). Row exists → open it. That is the whole happy path.
2. **No row → create it**, titled `Bot Chat`, born hidden, kicked off with the bot's intro. Creation
   adopts-before-minting: it re-runs the lookup first so a concurrent/pre-existing row is opened,
   never forked (`set_session_title` silently drops conflicting titles — returns 0 rows — which is how
   the 2026-08 infinite fork loop started).

**There is NO session-id pin.** The old design stored a pointer in `ui_meta['hermes-bots'].chat`;
five hardening waves (#88690, #90732, #90751, the #91791 revert, #92042) each guarded a new way it
dangled or was stolen (rows[0] steals, `last_session` adoptions, transient clears, a pin re-anchored
onto a cron session). A name cannot dangle; legacy `chat` keys in ui_meta are ignored and dropped.
**Recency must never win** (#91791 → #92042): canonical Bot Chats are unconditionally hidden from the
Sessions sidebar, so the bot row is the ONLY door — "newest visible session wins" walls the whole
relationship off behind a row that previews one session and opens another. Side-chats ("New chat
with this agent") are not plumbing-titled, stay visible in the sidebar, and are never the row's target.

Reviewer corollaries: no per-bot session browser (removed in #90732; don't add it back). Reject any
stored session-id pointer as canonical identity — including "as a fallback tier" or "for
verification". Reject anything consulting recency/visibility/"where the user left off" for the row's
target; such reports are about side-chats and the fix belongs in the Sessions sidebar hide-sweep.
The gateway reports the registry row as `canonical_session` on `profiles.list` (resolved server-side
by title); roster preview, activity signals, and the `/new`→`/compact` guard all read it, so preview
identity and click identity are the same row by construction. Contract tests:
in `src/plugins/hermes-bots/`: `canonical-chat-registry.test.ts` (tripwire: the open path never
reads/writes a stored pointer), `canonical-chat-creation.test.ts`, `canonical-chat-adopt-on-conflict.test.ts`,
`bot-row-opens-canonical-chat.test.ts`, `hide-bot-chats.test.ts`; plus repo-root
`tests/tui_gateway/test_profiles_list_canonical_session.py`.

### Group chats

Follow [the group contract](./canonical-groups.md): offer a control only when the gateway lists
its method, send only what the generated contract declares, never fall back to classic execution,
and give a Send's words back only on the gateway's `admitted: false` proof.
