# Bot Mode: one canonical forever-chat per bot

Long form of the Bot Mode rule in `apps/desktop/src/AGENTS.md`. The invariant regressed repeatedly
and cost users conversation history each time, so the reasoning, the rejected designs and the
contract tests are kept here in full; `AGENTS.md` keeps the rule and points at this page.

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
`apps/desktop/docs/bot-mode-one-canonical-forever-chat-per-bot.md`.
