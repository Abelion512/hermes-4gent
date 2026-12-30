# Hermes Agent - Development Guide

Read each area's auto-loaded `AGENTS.md` before editing. `scripts/check`: 12k chars here, 30k per chain.
The long form lives in one place: **`apps/docs/content/en/developer-guide/canonical-guide.md`** — project state,
the hard rules that apply everywhere, and what to do when context is lost. Read it once, then read the area
`AGENTS.md` for the code you are touching.

**Never give up on the right solution.**

A change to the stock system prompt or `tools[]` fails `tests/ci/test_prompt_surface.py` until
`scripts/ci/prompt_surface.py render` is committed with it, and that snapshot
(`tests/fixtures/prompt_surface/`) needs a hermes-agent-core approval to merge.

## How this work is done

1. **Read the decisions before the code.** A decision that is not written down gets re-invented, and two agents will invent it differently. The documents below are the record.
2. **Check the claim against the branch.** A file name, an export, or a component that a document mentions may not exist on the branch you are on. Confirm it before you write it into a patch or a doc.
3. **Prove it on a real build.** A component page is not proof; a plain prompt on the app is. State the lane, the model, and the commit.
4. **Count CI yourself.** Never report green on a bot's word. A red that already existed on the base branch is named as inherited, with the run that shows it.
5. **Write down what you cannot prove.** Mark it unconfirmed and say what to ask. Do not fill the gap with a guess.
6. **One decision, one ADR.** A choice that outlives its ticket gets a file in `docs/adr/`, with the alternatives that were rejected.

## Feature phases: documents before code

A feature moves through these phases in this order:

1. **idea/grill**
2. **research** (read-only, no code)
3. **spec**
4. **build**
5. **TDD**
6. **e2e live** (optional, state why when skipped)
7. **evaluator** (a different agent than the builder)
8. **iterate**
9. **commit-pr**

No phase may be skipped. Every PR states which phase it is in and what evidence accompanies it, and a PR that arrives without its documents goes back rather than in.

Two session rules hold for every phase: each session ends in a clean state that can be merged, and it leaves a progress file saying what is done, what is in flight and what is not started.

- Explore, plan, code, commit: <https://www.anthropic.com/research/claude-code-best-practices>
- A clean state and a progress file per session: <https://www.anthropic.com/engineering/effective-harnesses-for-long-running-agents>
- Generator and evaluator kept separate: <https://www.anthropic.com/engineering/harness-design-long-running-apps>

## Intelligent UI (OpenUI)

Before you change anything under `apps/desktop/src/openui/`, the transcript renderer, the `::ui` / `::openui` / `::intelligentui` directives, or the "Chat mode" setting, read in this order:

| Read | For |
|---|---|
| `docs/glossary.md` | The terms, including the retired product name that must not be used |
| `docs/prd/intelligent-ui.md` | Why the feature exists, the two lanes, the non-goals |
| `docs/sdd/intelligent-ui.md` | The renderer contract, the file map per surface, how to add a surface |
| `docs/uiux/intelligent-ui.md` | The design language and the per-component rules |
| `docs/adr/` | Every decision already taken, with what was rejected and why |
| `docs/goal.md`, `docs/progress.md` | What done means, what is proven, what is held |
| `docs/testing/intelligent-ui.md` | How to prove a change, the prompt corpus, the worst-case matrix |
| `docs/runbook/9160.md` | Build, back up, swap, restart and roll back the 9160 machine |
| `docs/backlog.md` | Where work items live (Notion, mirrored to Linear), and why not here |

`/ui` is a designed but unimplemented feedback channel. Read `docs/adr/0003-ui-feedback-command.md` and `docs/sdd/intelligent-ui.md` §3 before writing any of it.

## Changing anything that shows on screen

Follow this every time a change touches what a person sees. Skipping a step is how a change gets built, reviewed, and still misses.

1. **Find the reference first.** If there is a page the person using it already treats as right (for example `hermes.abelion.my.id`), that page is the reference. Do not infer the look from another build or from memory.
2. **Open both, and measure both yourself.** Same width, at least 1600 and 720, and both in the same session so you are looking at the two of them at once rather than at a memory of one. A single build on its own proves nothing.
3. **Write the differences down, one per line:** what to remove, what to add, what to change. Anything already the same stays out of the list and is not touched.
4. **Then fix.** Only what the list says.
5. **Proof comes from the running page,** after a build that actually contains the change. A component render, a mock, or a shot from another machine does not count.
6. **If the reference will not open, say so.** Do not guess the look and then ask the person using it about something you could have measured yourself.

Write the words for a person, not for a compiler: "arrow buttons", not "chevron controls"; "the card row", not "the rail".

## Lessons learned

- **Decisions kept only in chat are lost.** This document set exists because an agent re-invented a command that had already been designed. If a choice matters, it goes in `docs/adr/`.
- **A document is not evidence of code.** Confirm an export, a component, or a file exists on the branch before writing it into a patch, a PR body, or a doc.
- **A branch-only workflow cannot be dispatched from the UI.** GitHub lists workflows from the default branch, so a workflow added on a feature branch never appears for a manual run. Do not add one as a workaround; keep the change in scope.
- **The web upload page commits one directory per commit.** A change that spans directories becomes several commits, and the PR body should say so.
- **Report the difference between an inherited red and a caused red.** Point at the run on the base branch, or the red will be read as your regression.
- **An empty result from the source that owns the fact is an answer.** Stop searching once the owning source has answered.
- **When the lane changes, ask what the reader sees in the other lane.** Every defect in this area has been a message that rendered as nothing in the lane it was not written for.

## Routing Table

| Area | Read | Covers |
|---|---|---|
| `run_agent.py`, `agent/` | `agent/AGENTS.md` | turn phases, message flow, compression, model/aux resolution, i18n |
| `cli.py`, `hermes_cli/` | `hermes_cli/AGENTS.md` | CLI, slash registry, config, `hermes update`, profiles / multiplex |
| `gateway/` | `gateway/AGENTS.md` | adapters, guards, streaming, token locks, § Profile scope |
| `plugins/platforms/` new adapter | `gateway/platforms/ADDING_A_PLATFORM.md` | step-by-step guide |
| `tools/`, `agent/subagents/`, `browser/`, `speech/`, `terminal_backends/` | `tools/AGENTS.md` | tools, toolsets, backends, delegation |
| `plugins/`, `hermes_cli/plugins*.py` | `plugins/AGENTS.md` | plugin kinds, compat contract, in-tree policy |
| `plugin-catalog/` | `plugin-catalog/README.md` | admission rules (mirrored in the developer guide; keep identical) |
| `tui_gateway/`, `ui-tui/` | `tui_gateway/AGENTS.md` | process model, JSON-RPC, slash flow |
| `web/`, `hermes_cli/web_routers/` | `web/AGENTS.md` | deprecated dashboard; routers Desktop still uses |
| `apps/desktop/` | `apps/desktop/AGENTS.md`, `apps/desktop/src/AGENTS.md` | state authority, backend contract, Bot Mode |
| `skills/`, `optional-skills/`, `agent/curator*.py` | `skills/AGENTS.md` | authoring standards, curator |
| `cron/`, kanban | `cron/AGENTS.md` | scheduler invariants, kanban dispatcher |
| `persistence/`, `utils/` | their `AGENTS.md` | storage interface; what may live in `utils/` |
| `tests/` | `tests/AGENTS.md` | runner, placement, OS markers, `wine2e`, banned shapes |
| `pm/`, `pyproject.toml` | `pm/AGENTS.md` | pinning, PM environments, release-age rule |
| `hermes_platform/` | `hermes_platform/AGENTS.md` | host facts, resolvers |
| `acp_adapter/` | `apps/docs/content/en/developer-guide/acp-internals.md` | ACP server for editors |
| `providers/` | `providers/README.md` | `ProviderProfile` registry and ABC |

PR workflow: `CONTRIBUTING.md` (maintainers: the `hermes-agent-dev` skill, not shipped here).
