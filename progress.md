# Progress

**Purpose:** the current state of the work in this fork, so an agent that lost its context can resume without re-deriving it. No independent goal has been set for this fork yet: `goal.md` does not exist, and this file does not invent one. The temporary aim is to follow `NousResearch/hermes-agent` and carry any fork-only patch through a reconcile PR (see "Fork sync: reconcile first" in `AGENTS.md`). When Abelion sets a goal, it goes in `goal.md` and this paragraph points at it.

**How to use this file:** read it before starting work, and update it every time an item is finished or blocked - one row in the table, one line in the decisions when a later agent could get that choice wrong. This file is state, not a plan of record; if a `goal.md` appears and the two disagree, `goal.md` wins.

## Status

| Item | State | Note |
|---|---|---|
| #145 - interim assistant commentary when `display.streaming` is off (#147037) | done | merged into `main` as `335ace737415d49f672d454bee4c3957cdd4c045`; five files |
| #134 - same change on an older branch | closed | that branch carried 104 files of merged upstream history; content moved to #145 and the branch was left in place |
| #42 - `.github/AGENTS.md` lessons | re-check | blocked by the ruleset message "Code scanning is still expecting 2 results from CodeQL for df90e36 or dfaf1eb". That message comes from the "Require code scanning results" rule, which is off (Settings > Rulesets, 2026-12-19); the PR needs a re-run, not a workaround |
| CodeQL: each language scans when the diff touches it (branch `ci/codeql-pr-languages`) | in review | all eight configurations stay in `codeql.yml`; a `detect` job classifies the diff with `.github/actions/detect-changes` and a language runs only for its own lane. Docs-only pull request runs no scan, a Rust pull request runs three. Push to main, a dispatch and a canary run scan all eight. Scan body: `codeql-scan.yml` |
| Fork sync against upstream `main` | waiting on upstream | see "Fork sync: reconcile first" in `AGENTS.md` |
| OpenUI draws the chat's `::ui` cards | in review | `openui-chat.ts` writes the program per kind, `openui-chat-surface.tsx` draws it with the baseline as fallback, `plugin.ts` wires the directive; one switch, `hermes.aero.openui`. Proof: `e2e/core/openui-chat.spec.ts` (before/after pictures + card counts) in the `aero-cards-e2e` lane. Desktop and the live tab are untouched. |

## Decisions

- **#134 was rebuilt, not repaired.** Its branch merged `NousResearch:main` several times, so the diff against the fork's `main` was 104 upstream files plus the four that mattered - unreviewable. The same change was rebuilt as five files on a branch off `main`.
- **`display.interim_assistant_messages` is reused, not added.** The gateway and the API server already read that key; the CLI was the only surface not wiring `interim_assistant_callback`, which is why commentary disappeared when streaming was off.
- **A failed print is logged, not swallowed.** `except (OSError, UnicodeEncodeError, ValueError)` with `logger.exception(...)`: the health guard rejects `except Exception: pass`, and the agent's callback boundary already treats a raising callback as a dropped commentary line.
- **The chat-harness stub keeps the flag off.** `_prepare_for_chat` carries no interim-message printer, so `True` makes `_init_agent` raise; the wiring itself is covered by `tests/hermes_cli/test_interim_assistant_messages.py`.
- **Fixes to upstream files go upstream.** The fork does not carry patches to upstream code; see `AGENTS.md`.
- **The CodeQL trigger is the diff, not a schedule.** All eight configurations stay in `codeql.yml` with their category, query suite and severity. A `detect` job classifies the changed files with the same composite action ci.yaml uses, and each language runs only when the diff touches it: a docs-only pull request runs no scan, a Rust pull request runs `rust`, `rust-windows` and `rust-macos`. It fails open - a failed detect, a diff the classifier could not read, the 300-file compare cap, or a canary run runs every configuration - so "unknown" is never read as "touches nothing". The legs that ran on every pull request were there because the ruleset's "Require code scanning results" rule then demanded a result per configuration; that rule is off (checked 2026-12-19) and no CodeQL check is a required status check.

## Next

1. `#42`: re-run its checks. The rule that produced "Code scanning is still expecting 2 results" is off, so a fresh run should publish what the rule wanted; if it does not, that is a decision for Abelion, not a workaround.
2. When upstream `main` moves: one reconcile PR, per `AGENTS.md`.
3. Keep this file current - a finished or blocked item that is not in the table is invisible to the next agent.
