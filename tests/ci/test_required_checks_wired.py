"""The required-check fork check is called by a workflow, not left as a file nothing runs.

``.github/scripts/ci_required_checks.py`` compares the ruleset's required
status-check contexts with the check runs a commit actually produced. It spent
its life unreferenced: a guard that could not fire. This test fails if it goes
back to that state, if it starts comparing a commit that carries no check runs,
or if it stops running where every required context has had its chance to
appear.
"""

import importlib.util
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ".github/scripts/ci_required_checks.py"
WORKFLOW = "required-checks-drift.yml"

GATE = "All required checks pass (v2)"


def _workflow(name):
    yaml = pytest.importorskip("ruamel.yaml")
    return yaml.YAML(typ="base").load((ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8"))


def _job_steps(workflow):
    for job in (workflow.get("jobs") or {}).values():
        yield from job.get("steps") or []


def test_the_script_exists_where_the_workflow_runs_it():
    assert (ROOT / SCRIPT).is_file()


def test_a_workflow_runs_the_script():
    workflow = _workflow(WORKFLOW)
    calls = [s for s in _job_steps(workflow) if SCRIPT in (s.get("run") or "")]
    assert calls, f"{WORKFLOW} never runs {SCRIPT}"


def test_no_other_workflow_duplicates_the_call():
    """One caller: two would race each other and bill two runners for one answer."""
    callers = [
        path.name
        for path in sorted((ROOT / ".github" / "workflows").glob("*.yml"))
        if SCRIPT in path.read_text(encoding="utf-8")
    ]
    assert callers == [WORKFLOW]


def test_it_runs_after_ci_and_on_demand():
    """The aggregate gate only exists once CI finished; the pull request itself is too early."""
    triggers = _workflow(WORKFLOW)["on"]
    assert triggers["workflow_run"] == {"workflows": ["CI"], "types": ["completed"]}
    assert "workflow_dispatch" in triggers
    assert "pull_request" not in triggers


def test_it_compares_the_pull_request_head_and_not_the_merge_ref():
    """`refs/pull/<n>/merge` carries no check runs of its own."""
    workflow = _workflow(WORKFLOW)
    steps = [s for s in _job_steps(workflow) if SCRIPT in (s.get("run") or "")]
    head_sha = (steps[0].get("env") or {}).get("HEAD_SHA", "")
    assert "workflow_run.head_sha" in head_sha


def test_it_skips_a_cancelled_ci_run():
    """A cancelled run leaves lanes unfinished; their contexts never had a chance to appear."""
    job = next(iter(_workflow(WORKFLOW)["jobs"].values()))
    condition = job.get("if") or ""
    assert "cancelled" in condition
    assert "pull_request" in condition


def test_it_reads_check_runs_without_write_permissions():
    workflow = _workflow(WORKFLOW)
    permissions = workflow.get("permissions") or {}
    assert permissions.get("contents") == "read"
    assert permissions.get("checks") == "read"
    assert "write" not in " ".join(f"{k}:{v}" for k, v in permissions.items())


def _script_module():
    spec = importlib.util.spec_from_file_location("ci_required_checks", ROOT / SCRIPT)
    if spec is None or spec.loader is None:
        raise ImportError("Failed to load ci_required_checks.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def _serve(monkeypatch, module, names):
    """Answer the ruleset and the commit's check runs from a list of names."""

    def fake_get(url, token):
        if "/rules/branches/" in url:
            return [
                {
                    "type": "required_status_checks",
                    "parameters": {"required_status_checks": [{"context": GATE}]},
                }
            ]
        return {"check_runs": [{"name": name} for name in names]}

    monkeypatch.setattr(module, "_get", fake_get)


def _ci_env(monkeypatch):
    monkeypatch.setenv("GITHUB_TOKEN", "test-token")
    monkeypatch.setenv("GITHUB_REPOSITORY", "Abelion512/hermes-4gent")
    monkeypatch.setenv("HEAD_SHA", "124e455500000000000000000000000000000000")


def test_a_gate_that_never_ran_is_a_warning_not_a_failure(monkeypatch, capsys):
    """#541: the gate's run was queued, and the check called that drift."""
    module = _script_module()
    _ci_env(monkeypatch)
    _serve(monkeypatch, module, ["Dependency review", "Kilo Code Review"])
    assert module.main() == 0
    out = capsys.readouterr().out
    assert "warning" in out
    assert GATE in out


def test_a_renamed_gate_is_a_failure(monkeypatch, capsys):
    """The gate reports under a bumped version: no run will ever satisfy the ruleset."""
    module = _script_module()
    _ci_env(monkeypatch)
    _serve(monkeypatch, module, ["All required checks pass (v3)", "Dependency review"])
    assert module.main() == 1
    assert "All required checks pass (v3)" in capsys.readouterr().out


def test_a_gate_that_is_present_and_matches_passes(monkeypatch, capsys):
    module = _script_module()
    _ci_env(monkeypatch)
    _serve(monkeypatch, module, [GATE, "Dependency review"])
    assert module.main() == 0
    assert "ok (1 required contexts all have check runs)" in capsys.readouterr().out
