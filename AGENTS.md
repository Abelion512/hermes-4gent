# Hermes Agent - Development Guide

Read each area's auto-loaded `AGENTS.md` before editing. `scripts/check`: 12k chars here, 30k per chain.
The long form lives in one place: **`apps/docs/content/en/developer-guide/canonical-guide.md`** — project state,
the hard rules that apply everywhere, and what to do when context is lost. Read it once, then read the area
`AGENTS.md` for the code you are touching.

**Never give up on the right solution.**

How it's done: `docs/skills/`. Fork sync: `docs/skills/fork-sync/`. PR body and review comments: `.github/AGENTS.md`.

A change to the stock system prompt or `tools[]` fails `tests/ci/test_prompt_surface.py` until
`scripts/ci/prompt_surface.py render` is committed with it, and that snapshot
(`tests/fixtures/prompt_surface/`) needs a hermes-agent-core approval to merge.

## Routing Table

| Area | Read | Covers |
|---|---|---|
| `run_agent.py`, `agent/` | `agent/AGENTS.md` | turn phases, message flow, compression, model/aux resolution, i18n |
| `cli.py`, `hermes_cli/` | `hermes_cli/AGENTS.md` | CLI, slash registry, config, `hermes update`, profiles / multiplex |
| `gateway/` | `gateway/AGENTS.md` | adapters, guards, streaming, token locks, § Profile scope |
| `plugins/platforms/` new adapter | `gateway/platforms/ADDING_A_PLATFORM.md` | step-by-step guide |
| `tools/`, `agent/subagents/`, `browser/`, `speech/`, `terminal_backends/` | `tools/AGENTS.md` | tools, toolsets, backends, delegation |
| `plugins/`, `hermes_cli/plugins*.py` | `plugins/AGENTS.md` | plugin kinds, compat contract, in-tree policy |
| `plugin-catalog/`, `agent-catalog/` | their `README.md` | admission rules (mirrored in the developer guide; keep identical) |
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
