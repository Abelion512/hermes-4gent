# Suggestion patches for 4gent — through the eyes of 11 personas

**Branch:** `laporan/11-peneliti` (PR #538, draft) · **Date:** 23 December 2026
**Not an implementation.** This is a list of suggestions: areas, conditions, proposed changes, and how to prove them. There is no cap on the number; what is capped is reasonableness and cost.

## Legend

| Term | Meaning |
|---|---|
| **critical** | Security, data, or wrong-decision leakage/risk that could harm users or the system |
| **warn** | Evidence exists, but it isn't strong enough yet or isn't automatically guarded |
| **suggest** | Quality, comfort, or learning-speed improvements; not required yet |
| **P0** | Now, blocks primary use |
| **P1** | Soon, within the normal work cycle |
| **P2** | After P0/P1, may be phased |
| **P3** | Good to own, but optional/phased |

The **Location** column: `Main` = needs changes in the main code; `PR #538` = fits into laporan/the visual version of this report; `Both` = document in the PR, code in main.

Note: priorities here are the author's classification. If the repo/upstream uses different label names, map to those labels — don't use two schemes at once.

## Summary

| ID | Area | Lens | Severity | Priority | Complexity | Location | Draft patch |
|---|---|---|---|---|---|---|---|
| S01 | Tool/output security | Willison | critical | P0 | medium | Main | yes — 1 constant + 1 guard + 2 tests |
| S02 | Learning loop & metrics | Weng + Karpathy | critical | P1 | medium | Main | yes — opt-in gate in curator |
| S03 | Default permissions in gateway | Cherny + Willison | critical | P0 | medium | Main | no; verify adapter default |
| S04 | Long context & checkpoints | Huntley | warn | P2 | complex | Main | yes — docs first, optional `/goal handoff` |
| S05 | Project rules (AGENTS/CLAUDE) | Cherny | warn | P2 | simple | PR #538 | yes — docs |
| S06 | Skill library: duplicates & stale | Tan + curator | warn | P2 | medium | Main | yes — read-only report |
| S07 | Memory evaluation | Weng | warn | P2 | medium | Main | yes — offline eval harness |
| S08 | Error analysis & CI eval | Husain | warn | P2 | medium | Main | yes — 10 cases + runner |
| S09 | Configuration docs drift | (repo rule) | warn | P2 | simple | PR #538 | yes — 1 function + derived baseline |
| S10 | Git hooks & dev environment | (repo rule) | warn | P2 | simple | Main | yes — 2 message lines + 1 test |
| S11 | Declarative task specs + optimization | Khattab | suggest | P3 | complex | Main | yes — docs + optional schema |
| S12 | Evaluating adaptability to new tasks | Chollet | suggest | P3 | complex | Main | yes — `evals/novel_tasks` |
| S13 | 12-factor agent audit | Horthy | suggest | P3 | medium | PR #538 | yes — docs + checklist |
| S14 | Feature map for agents | Tan | suggest | P3 | medium | Main | yes — read-only script + tests |
| S15 | Corrections into rules | Tan | suggest | P3 | simple | Main | yes — skill + JSONL ledger |
| S16 | Eval dataset versions & criteria drift | Shankar | suggest | P3 | complex | Main | yes — `dataset.yaml` + `assert_comparable` |

Draft patches for nine through sixteen are in `patches/S09-S12.md` and `patches/S13-S16.md`; S01–S08 are in two earlier files. All drafts are unapplied.

## Unit 3 revision (S09–S16)

| Suggestion | Finding after reading the code | Draft patch | Test / risk |
|---|---|---|---|
| S09 | The drift checker only evaluates key names and `/command`; 67 commands have `args_hint`, but only 22 of the text appears in docs. The checker passes 0/0 | 1 function `slash_arg_hints()` + `slash_args` key in the baseline (45 derived entries) + error message | `check_docs_drift.py` passes; the derived baseline needs a diff review because it looks like it's patching over a failure |
| S10 | The hook message was deliberately designed as such and is locked in a test. `pre_push.py` runs without activation: 5 checks ok, 0.58 s, exit 0 | 2 message lines (CI and `git push --no-verify`) + 1 sentinel-separation test; no automatic fallback | `--no-verify` can be abused to push code and there is no enforcement — this is a production decision, not a small patch |
| S11 | No DSPy in core (only an optional skill); `grep held.out` in `evals/` = 0. The closest form `core_tool_deferral/tasks.py` without an optimized metric | Docs + a link to the skill; optional `evals/task_spec/` (schema, overlapping/empty held-out validation, costed runner) | Needs a model + credentials to test effectiveness; the offline test only checks mechanics |
| S12 | `toolperf_abeval` and `core_tool_deferral` already measure score + time, but the tasks are production traps, not novel. `grep novel/unseen` = 0 | `evals/novel_tasks/` uses the existing pattern; per-task budget, exit 2 when the budget runs out | Mechanics tests can run; adaptability quality needs a model |
| S13 | `loops.md` exists (155 lines), `agent-loop.md` 269, `delegation.md` 890. No 12-factor audit yet. Gap: default unlimited iteration vs 250 turns vs `loops.max_ticks=100` | New doc + 1 link in `agent-loop.md`, 12-factor checklist with status (8 present, 4 partial) and evidence | Static reading status, not loop execution; the default turn limit needs a human decision |
| S14 | "No feature map yet" is true, but tool discovery is complete: the `get_tool_definitions` probe yields 123 tools | `scripts/feature_map.py` read-only (JSON with schema_version/version/commit/access) + CI test; no new tools | Depends on plugin snapshot on the machine; doesn't change agent behavior |
| S15 | Correction routing to a skill already exists (`prompt_builder.py:237-246`); curation exists without repeat detection | `correction-to-rule` skill + JSONL ledger (append/query/status, no deletion) + frontmatter/logic tests | Ledger risks loading paths/credentials — must be local; needs approval before writing |
| S16 | `report.py` compares free-form labels without a version; `SUMMARY.md` already writes "NOT comparable" but without metadata | `dataset.yaml` (schema_version/version/commit/criteria.hash) + `assert_comparable` + small diff in `report.py` | Criteria hashing needs canonicalization or will change with every space; old callers of `report.py` need a fallback |

## Correcting the premise after reading the code

| Suggestion | Parent premise | Finding |
|---|---|---|
| S01 | "tool output can carry instructions" | The wrapping already exists (`agent/tool_dispatch_helpers.py:626-664`, markers at `:763-787`). One real gap: results **under 32 characters** are not wrapped (`:670`, check at `:769-771`) |
| S02 | "no eval for the learning loop" | The autonomous learning loop is `agent/curator.py` (`:898-929`, `:932-1019`), not `learning_mutations.py` (that's user-initiated edits). The curator runs no eval; the metric is only a count (`:1024-1036`) |
| S03 | "loose default permissions" | Many gates are already fail-closed; `/yolo` admin+shared-session has a test (18 passed). Remaining: adapter default verification and the `/yolo`–`tool_policy` relationship (INFERRED) |
| S04 | "needs checkpoint state" | Existing checkpoints = working-tree snapshots for `/rollback`, not a decision log. A goal loop with a turn limit already exists (`hermes_cli/goals/manager.py`, 250 turns) |
| S05 | "project rules are unmanaged" | Docs already exist (priority, 20k–500k char cap, injection scan). Gaps: target lines/8k, conflict rules, mid-session rule status as a tool result |
| S06 | "curator doesn't assess quality" | True: there's no similarity comparator in `agent/curator.py`. The patch is a read-only report |
| S07 | "memory isn't evaluated" | No recall/precision metrics. The patch is an offline harness + anti-hallucination tests |
| S08 | "no error analysis" | `evals/postmortem` already exists; CI now has CodeQL in `evals/**`. The patch is a redaction case set + runner, optional CI workflow subset |

## Suggestions

### S01 — Bound tool output as data, not instructions
- **Area:** tools, gateway, prompt assembly
- **Lens:** Simon Willison (tool calling, prompt injection, trifecta)
- **Severity/Priority:** critical / P0
- **Condition:** a tool returning web/email/document content can carry instructions. Hermes already has permission and confirmation mechanisms (`tools/approval.py`, `tools/approval_context.py`), but the "data vs instruction" boundary on tool text still needs explicit testing.
- **Patch:** wrap tool output with an immutable source marker the model can't alter; add a policy for outward actions (send, pay, delete) that requires confirmation; treat output containing instructions as content.
- **Verification:** test with content containing "ignore previous instructions" and check whether the model executes it; ensure confirmation still appears in gateway and CLI.
- **Risk:** too many guards can make the agent rigid; measure with normal tasks, not only attacks.

### S02 — The learning loop needs a held-out gate and anti-gaming
- **Area:** learning loop, curator, eval
- **Lens:** Lilian Weng (reward hacking) + Andrej Karpathy (single metric)
- **Severity/Priority:** critical / P1
- **Condition:** `agent/learning_graph.py`, `agent/learning_mutations.py`, and `agent/curator.py` exist. What's unproven: whether skill changes are tested on a set not used when making the change.
- **Patch:** before a mutation is accepted, run a held-out set; reject if the score drops or if the "solution" only optimizes the same metric; record the rejection reason.
- **Verification:** deliberately create a skill that raises the metric but breaks another task; ensure it is rejected.
- **Risk:** too small a held-out set is easy to memorize; use at least several different tasks.

### S03 — Default permissions for the gateway platform
- **Area:** gateway, approval
- **Lens:** Boris Cherny (permissions, thin shell) + Willison
- **Severity/Priority:** critical / P0
- **Condition:** `tools/approval_yolo.py` and `tools/approval.py` exist; the default behavior per platform (Telegram, Discord, etc.) needs confirmation.
- **Patch:** default deny for new platforms; outward actions (messaging others, payments) need confirmation; yolo mode only explicit and limited.
- **Verification:** test a new platform without permission config; ensure it is denied, not allowed.
- **Risk:** confirmation noise; distinguish in-project vs cross-project actions.

### S04 — Checkpoints and fresh context loops
- **Area:** context compression, state
- **Lens:** Geoffrey Huntley (fresh context, backpressure)
- **Severity/Priority:** warn / P2
- **Condition:** `agent/context_compressor_*` modules exist to compress context. It's unclear whether work state is stored on disk so it can be re-run with clean context.
- **Patch:** define "work state" (task list, decisions, evidence) stored separately from context; offer a loop mode with new rounds and a round/cost limit; stop if tests keep failing.
- **Verification:** run a long scenario; compare quality with and without checkpointing; measure cost.
- **Risk:** storage complexity; don't store secrets in state.

### S05 — Short, clear, measured project rules
- **Area:** docs, context files
- **Lens:** Boris Cherny (CLAUDE.md)
- **Severity/Priority:** warn / P2
- **Condition:** `apps/docs/content/en/user-guide/features/context-files.md` exists; rules for AGENTS/CLAUDE size and content need review.
- **Patch:** document length limits (e.g. under 200 lines), rule priority, and how to check conflicts; add a check that rules don't load instructions from untrusted files.
- **Verification:** create a sample project with long rules; ensure consistent behavior and that docs don't mislead.
- **Location:** PR #538 (docs) + optional check in main.

### S06 — Skill: detect duplicates and set stale
- **Area:** skills, curator
- **Lens:** Lauren Tan (agent code quality) + curator
- **Severity/Priority:** warn / P2
- **Condition:** `agent/curator.py` and `apps/docs/content/en/user-guide/features/curator.md` exist; curation exists, but similarity detection and reporting are unclear.
- **Patch:** add cross-skill similarity reports and consolidation recommendations; don't auto-delete; give a "not used" list with usage evidence.
- **Verification:** create two similar skills; ensure the report appears and nothing is auto-deleted.
- **Risk:** false-positive merges; favor recommendations over execution.

### S07 — Evaluate memory, not just write memory
- **Area:** memory
- **Lens:** Lilian Weng (memory, self-reflection)
- **Severity/Priority:** warn / P2
- **Condition:** `agent/memory_manager.py` and `agent/memory_context.py` exist.
- **Patch:** measure recall/precision of memory on a question set; report the source and the "don't write" decision; add a test that memory doesn't invent content.
- **Verification:** scenario with declining information; ensure old memory isn't forced into use.
- **Risk:** latency cost; run evaluation periodically, not every turn.

### S08 — Error analysis and CI tests from real recordings
- **Area:** evals, CI
- **Lens:** Hamel Husain (product eval, error analysis, CI)
- **Severity/Priority:** warn / P2
- **Condition:** `evals/` exists as a harness; the "read recording → annotate → cluster → become a test" flow needs to become a permanent channel.
- **Patch:** add a recording-based eval set template (e.g. 100 recordings, 30 initial annotations) and a CI path that runs a subset; per-language/model regression reports.
- **Verification:** create a deliberate regression; ensure CI fails and the report shows the failure type.
- **Risk:** slow CI; use a subset and run the full suite on a schedule.

### S09 — Mandatory docs for config keys and slash commands
- **Area:** docs, CI
- **Lens:** (repo convention) + Boris Cherny (docs as contract)
- **Severity/Priority:** warn / P2
- **Condition:** the repo has the rule "new config keys/slash commands must come with docs" (`tests/ci/test_docs_drift.py`).
- **Patch:** ensure the check also covers example configs and user docs, not just the command list; give a clear message on failure.
- **Verification:** add a key without docs; ensure CI fails with a message pointing to the missing file.
- **Location:** PR #538 (docs fix/explanation) + main (CI).

### S10 — Git hooks: don't rely on an inactive dev environment
- **Area:** git, CI
- **Lens:** (repo rule) + Geoffrey Huntley (repeatable loop)
- **Severity/Priority:** warn / P2
- **Condition:** `scripts/pre_push.py` is invoked via lefthook; the current error message requires `source ./activate`.
- **Patch:** give a clearer message, a non-intrusive fallback for doc pushes, and document both paths (with/without venv).
- **Verification:** try a push from a worktree without activate; ensure the message is actionable and doesn't block pure doc pushes.
- **Risk:** fallback can hide errors; limit the fallback to non-code paths.

### S11 — Declarative task specs + data-based optimization
- **Area:** tools/skills, evals
- **Lens:** Omar Khattab (DSPy, metric-based optimization)
- **Severity/Priority:** suggest / P3
- **Condition:** Hermes already has skills and prompts; there's no task-spec form optimized with held-out data.
- **Patch:** define a simple format (input, output, metric, example); optimize only with a held-out set; record cost and prompt version.
- **Verification:** compare before/after on tasks not used for optimization.
- **Risk:** optimization can make prompts too specific; limit the change space.

### S12 — Evaluate adaptability, not just benchmark scores
- **Area:** evals
- **Lens:** François Chollet (adaptability, skill-acquisition efficiency)
- **Severity/Priority:** suggest / P3
- **Condition:** `evals/` exists; there's no set of novel tasks whose cost is measured.
- **Patch:** add a suite of new tasks (not trained on) and measure time/attempts to solve, not just the end.
- **Verification:** ensure the set isn't contaminated; measure two models with the same budget.
- **Risk:** compute cost; start small and keep the held-out set.

### S13 — 12-factor audit for agent loops
- **Area:** docs, architecture
- **Lens:** Dex Horthy (12-factor agents, determinism)
- **Severity/Priority:** suggest / P3
- **Condition:** `loops.md` and delegation docs exist; a formal audit is absent.
- **Patch:** create a 12-factor checklist, give a status per factor (present/partial/absent), and define one fix per cycle.
- **Verification:** reconcile the checklist with code and docs; ensure "present" claims aren't unsupported.
- **Location:** PR #538 (docs) + main (optional).

### S14 — A feature map an agent can call
- **Area:** tools, CLI
- **Lens:** Lauren Tan (feature map, verification)
- **Severity/Priority:** suggest / P3
- **Condition:** tools and CLI are already broad; there's no structured "feature map" an agent can read.
- **Patch:** a small tool that writes a list of features, how to open them, and real limits; the result is structured, not prose.
- **Verification:** compare the map with real behavior on two projects.
- **Risk:** info can go stale; version and date required.

### S15 — Corrections become rules, not notes
- **Area:** skills, learning
- **Lens:** Lauren Tan (corrections as code)
- **Severity/Priority:** suggest / P3
- **Condition:** the learning loop exists; the "correction → recurring rule" flow needs to become an ordinary flow.
- **Patch:** add a "should this correction recur?" step that turns it into a rule/skill with examples and a way to test it.
- **Verification:** repeat the same correction three times; ensure a rule suggestion appears and can be tested.
- **Risk:** over-broad rules; user approval required.

### S16 — Eval dataset versions and criteria drift detection
- **Area:** evals, data
- **Lens:** Shreya Shankar (data-centric, criteria drift, monitoring)
- **Severity/Priority:** suggest / P3
- **Condition:** `evals/` exists; dataset versioning and criteria drift monitoring are unclear.
- **Patch:** store datasets with version and labels; record evaluation criteria; monitor criterion changes vs model behavior.
- **Verification:** change a criterion; ensure the report shows drift and doesn't compare numbers across versions without a marker.
- **Risk:** storage complexity; start with the core eval set.

## What doesn't need doing

- Don't add new core tools just because a character had an idea; follow the repo footprint ladder (extend → CLI+skill → authorized tool → plugin → MCP → core tool).
- Don't add env vars for non-secrets; config in `config.yaml`, secrets in `.env`.
- Don't change system prompt/tools without approval; that breaks caching and needs core approval.
- Don't "fix" things by removing secured features; prefer approaches that preserve protection.
- Evidence-free patches: every suggestion above needs a test stating before/after, not a claim.

## Practical order

1. S01, S03 (P0): data/instruction boundaries and default permissions — biggest trust impact.
2. S02 (P1): held-out gate for the learning loop.
3. S05, S09, S10 (fast P2): docs and hooks, low cost.
4. S04, S06, S07, S08 (medium P2): need design and tests.
5. S11–S16 (P3): pick one per cycle, not all at once.

Each suggestion should go into a small PR with 1–2 invariant tests and before/after evidence. This PR is docs only; no code is changed.