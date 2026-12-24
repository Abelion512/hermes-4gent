"""Opt-in held-out gate in agent/curator.py (S02).

The LLM consolidation fork must not run when the operator asked for a held-out gate
and no held-out result is recorded. With no ``curator.require_held_out`` the default
path is untouched: the fork runs exactly as before.

All tests are offline: `_run_llm_review` is stubbed, and the real fork is never spawned.
"""

from __future__ import annotations

import importlib
import threading
from pathlib import Path

import pytest


@pytest.fixture
def curator_env(tmp_path, monkeypatch):
    """Isolated HERMES_HOME + freshly reloaded curator/skill_usage modules."""
    home = tmp_path / ".hermes"
    (home / "skills").mkdir(parents=True)
    monkeypatch.setattr(Path, "home", lambda: tmp_path)
    monkeypatch.setenv("HERMES_HOME", str(home))

    import tools.skill_usage as usage
    importlib.reload(usage)
    from agent import curator
    importlib.reload(curator)

    # Default config: no keys, i.e. gate off. Per-case monkeypatch overrides it.
    monkeypatch.setattr(curator, "_load_config", dict)
    monkeypatch.setattr(usage, "_prune_builtins_enabled", lambda: False)

    yield {"home": home, "curator": curator, "usage": usage}

    # Teardown: a review launched with synchronous=False leaves a daemon thread that
    # writes .curator_state into whatever home is configured next. Join it while this
    # test's HERMES_HOME is still pinned.
    for t in threading.enumerate():
        if t.name == "curator-review" and t.is_alive():
            t.join(timeout=10.0)


def _write_skill(skills_dir: Path, name: str) -> None:
    d = skills_dir / name
    d.mkdir(parents=True, exist_ok=True)
    (d / "SKILL.md").write_text(
        f"---\nname: {name}\ndescription: x\n---\n", encoding="utf-8",
    )


def _one_agent_skill(curator_env) -> Path:
    skills_dir = curator_env["home"] / "skills"
    _write_skill(skills_dir, "a")
    curator_env["usage"].mark_agent_created("a")
    return skills_dir


def _recording_stub(monkeypatch, c) -> list[str]:
    """Replace the LLM fork and record every prompt it receives."""
    prompts: list[str] = []

    def _stub(prompt: str) -> dict:
        prompts.append(prompt)
        return {"final": "", "summary": "stub", "model": "stub-model",
                "provider": "stub-provider", "tool_calls": [], "error": None}

    monkeypatch.setattr(c, "_run_llm_review", _stub)
    return prompts


def _run_review(c, monkeypatch, *, require_held_out: bool, verified: bool | None):
    """Run one synchronous consolidation pass and return (prompts, final summary)."""
    monkeypatch.setattr(c, "_load_config", lambda: {"require_held_out": require_held_out})
    if verified is not None:
        c.save_state({**c.load_state(), "last_held_out_ok": verified})
    prompts = _recording_stub(monkeypatch, c)
    c.run_curator_review(synchronous=True, consolidate=True, dry_run=True)
    return prompts, c.load_state().get("last_run_summary") or ""


def test_default_runs_the_llm_fork_unchanged(curator_env, monkeypatch):
    """Gate off (no config key): the fork runs, so current behavior is preserved."""
    c = curator_env["curator"]
    _one_agent_skill(curator_env)

    prompts, summary = _run_review(c, monkeypatch, require_held_out=False, verified=None)

    assert len(prompts) == 1
    assert "llm: stub" in summary
    assert "held-out not verified" not in summary


def test_opt_in_without_a_recorded_result_skips_the_fork(curator_env, monkeypatch):
    """Opt-in, no `last_held_out_ok`: the fork must not run and the reason is visible."""
    c = curator_env["curator"]
    _one_agent_skill(curator_env)

    prompts, summary = _run_review(c, monkeypatch, require_held_out=True, verified=None)

    assert prompts == []
    assert "llm: skipped (held-out not verified)" in summary
    # The run still completes and records the skip; only the fork is refused.
    assert "held-out not verified" in c.load_state()["last_run_summary"]


def test_opt_in_with_explicit_false_skips_the_fork(curator_env, monkeypatch):
    """A recorded `false` is as unverified as a missing key — never "verified" by accident."""
    c = curator_env["curator"]
    _one_agent_skill(curator_env)

    prompts, summary = _run_review(c, monkeypatch, require_held_out=True, verified=False)

    assert prompts == []
    assert "held-out not verified" in summary


def test_opt_in_with_a_recorded_true_allows_the_fork(curator_env, monkeypatch):
    """The gate opens only on an explicit recorded pass."""
    c = curator_env["curator"]
    _one_agent_skill(curator_env)

    prompts, summary = _run_review(c, monkeypatch, require_held_out=True, verified=True)

    assert len(prompts) == 1
    assert "llm: stub" in summary


def test_gate_failure_never_falls_through_to_the_fork(curator_env, monkeypatch):
    """If the gate's own state read is broken, the fork must still not run.

    The helper reads a missing file as an empty state, so a corrupt or unwritable
    `.curator_state` yields False (deny) rather than a crash or an allow.
    """
    c = curator_env["curator"]
    _one_agent_skill(curator_env)
    (curator_env["home"] / "skills" / ".curator_state").write_text("{not json", encoding="utf-8")

    monkeypatch.setattr(c, "_load_config", lambda: {"require_held_out": True})
    prompts = _recording_stub(monkeypatch, c)
    c.run_curator_review(synchronous=True, consolidate=True, dry_run=True)

    assert prompts == []