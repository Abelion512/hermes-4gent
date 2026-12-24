---
title: "12-Factor Audit: Agent Loops"
description: "A per-factor status audit of Hermes agent loops against the 12-Factor Agents checklist, with file:line evidence and one fix per cycle."
sidebar_position: 4
---

# 12-Factor Audit: Agent Loops

This page audits Hermes agent loops against the twelve factors from Dex Horthy's
*12-Factor Agents* (the checklist in the `humanlayer/12-factor-agents` README: natural
language to tool calls, own your prompts, own your context window, tools are structured
outputs, unify execution and business state, launch/pause/resume, contact humans with tool
calls, own your control flow, compact errors, small focused agents, trigger from anywhere,
stateless reducer).

> **These statuses are a static reading of this checkout, not an executed loop.** No model
> call or agent run produced them. Each row cites the source that supports the status; a
> status is only as good as its citation. Re-read the cited lines before changing a status,
> and update the citation when the code moves.

## How to read the table

| Status | Meaning |
|---|---|
| **Ada** | The factor is implemented and the cited lines show it. A known edge case may be named in the fix column for a decision; it does not by itself make the factor Parsial. |
| **Parsial** | A core path is partly implemented, missing, or gappy. The fix column names it. |
| **Tidak** | Not implemented. (None in this cycle.) |

Glosses: Ada = Yes, Parsial = Partial, Tidak = No.

**Rules for this audit (documentation discipline, no runtime change):**

1. **One fix per cycle.** The fix column names at most one item; the proposed order below is
   the order for the next cycles.
2. A fix may be added only when its evidence line changed. If the code moved, update the
   citation before proposing a fix — do not leave a stale line number as a fix trigger.
3. This audit deliberately changes no default behavior. Changing a limit or a default is a
   product decision with user impact, not a documentation patch.
4. Statuses are per-factor, not per-release. A factor can be Ada today and Parsial after a
   refactor that moves the behavior elsewhere; re-check before relying on it.

## The twelve factors

| # | Factor | Status | Evidence | One fix for this cycle |
|---|---|---|---|---|
| 1 | Natural language → tool calls | Ada | `tools/schemas.py:103`, `tools/calls.py:505` | — |
| 2 | Own your prompts | Parsial | `agent/prompt_builder.py:237-246` | List the external prompt sources (plugin/connector) and the rules for when they must not be used |
| 3 | Own your context window | Ada | `apps/docs/content/en/developer-guide/agent-loop.md:230-231`, `apps/docs/content/en/developer-guide/agent-loop.md:235-239` | — |
| 4 | Tools are structured outputs | Ada | `agent/tool_dispatch_helpers.py:626`, `agent/tool_dispatch_helpers.py:668-670`, `agent/tool_dispatch_helpers.py:770` | Make an explicit decision on output under 32 characters: wrapped or exempted, documented |
| 5 | Unify execution and business state | Parsial | `agent/session_persistence.py:628`, `agent/session_persistence.py:668` | Publish a state map: what lives in the session DB, what lives in kanban/backend |
| 6 | Launch/pause/resume | Ada | `apps/docs/content/en/user-guide/features/loops.md:90-96`, `hermes_cli/goals/manager.py:1390`, `hermes_cli/goals/manager.py:1398` | — |
| 7 | Contact humans with tool calls | Ada | `tools/clarify_tool.py:221`, `agent/tool_executor.py:743`, `agent/tool_executor.py:933` | — |
| 8 | Own your control flow | Parsial | `apps/docs/content/en/developer-guide/agent-loop.md:196-198`, `session_rules/automation.py:14`, `apps/docs/content/en/user-guide/features/loops.md:76` | One explicit global turn limit plus the behavior when it is exceeded (stop, summarize, or ask for confirmation) |
| 9 | Compact errors | Ada | `apps/docs/content/en/developer-guide/agent-loop.md:212`, `apps/docs/content/en/developer-guide/agent-loop.md:214`, `apps/docs/content/en/developer-guide/agent-loop.md:216-222`, `apps/docs/content/en/developer-guide/agent-loop.md:224` | — |
| 10 | Small focused agents | Ada | `apps/docs/content/en/developer-guide/agent-loop.md:197` | — |
| 11 | Trigger from anywhere | Ada | `apps/docs/content/en/user-guide/features/loops.md:98` | — |
| 12 | Stateless reducer | Parsial | `agent/session_persistence.py:628` | Separate the state that must be rebuilt from session state, and document the limits |

## The main gap: factor 8

The defaults are stated in three places and do not add up to one rule:

- `apps/docs/content/en/developer-guide/agent-loop.md:196-198` says the default iteration budget is unlimited
  (`agent.max_turns: null`), with subagents getting their own budget from
  `delegation.max_iterations` parsed by the same resolver.
- `session_rules/automation.py:14` sets `DEFAULT_MAX_TURNS = 250` for goal/automation runs.
- `apps/docs/content/en/user-guide/features/loops.md:76` sets the loop backstop at `loops.max_ticks`, default 100.

A user can therefore hit a hard stop at 100 ticks in a loop, at 250 turns in an automation,
or not at all in a plain chat — and the three caps are not explained as one policy. That
ambiguity, not the existence of any limit, is the gap. The proposed fix is one explicit
global limit and one documented behavior when it is reached; the value and the default stay a
product decision and are not changed by this audit.

## Proposed order

1. **Cycle 1 — factor 8 (global limit).** One implicit stipulation in three places
   (`apps/docs/content/en/developer-guide/agent-loop.md:196`,
   `session_rules/automation.py:14`, `apps/docs/content/en/user-guide/features/loops.md:76`)
   is the easiest thing for users to miscalculate cost by.
2. **Cycle 2 — factor 12 (stateless reducer).** Decide which state must be rebuildable from
   the session and which is intentionally in-memory.
3. **Cycle 3 — factor 5 (execution vs business state).** Publish the state map.

## Verification note

The statuses above are a static reading of the cited files at the commit this page was
written for. They were not produced by running a loop, and factors 3, 9, 10 and 11 rest on
existing documentation as much as on code. The one thing this page guarantees mechanically
is its own consistency: twelve rows, every status backed by a non-empty cited line, and a
live link from the agent-loop page (asserted by `tests/ci/test_12_factor_audit.py`).

## Related

- [Agent Loop Internals](./agent-loop.md)
- [Loops and `/loop`](../user-guide/features/loops.md)
