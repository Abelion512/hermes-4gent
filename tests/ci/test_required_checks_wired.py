"""The required-check fork check is called by a workflow, not left as a file nothing runs.

``.github/scripts/ci_required_checks.py`` compares the ruleset's required
status-check contexts with the check runs a commit actually produced. It spent
its life unreferenced: a guard that could not fire. This test fails if it goes
back to that state, or if the workflow that runs it stops triggering where the
question makes sense.
"""

from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ".github/scripts/ci_required_checks.py"
WORKFLOW = "required-checks-drift.yml"

def _workflow(name):
    yaml = pytest.importorskip("ruamel.yaml")
    return yaml.YAML(typ="base").load((ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8"))


def _step_commands(workflow):
    """Every ``run:`` body in the workflow, job by job."""
    for job in (workflow.get("jobs") or {}).values():
        for step in job.get("steps") or []:
            command = step.get("run")
            if command:
                yield command


def test_the_script_exists_where_the_workflow_runs_it():
    assert (ROOT / SCRIPT).is_file()


def test_a_workflow_runs_the_script():
    workflow = _workflow(WORKFLOW)
    calls = [c for c in _step_commands(workflow) if SCRIPT in c]
    assert calls, f"{WORKFLOW} never runs {SCRIPT}"


def test_no_other_workflow_duplicates_the_call():
    """One caller: two would race each other and bill two runners for one answer."""
    callers = []
    for path in sorted((ROOT / ".github" / "workflows").glob("*.yml")):
        if SCRIPT in path.read_text(encoding="utf-8"):
            callers.append(path.name)
    assert callers == [WORKFLOW]


def test_it_runs_on_a_pull_request_and_on_main():
    triggers = _workflow(WORKFLOW)["on"]
    assert "pull_request" in triggers
    assert triggers["push"] == {"branches": ["main"]}
    assert "workflow_dispatch" in triggers


def test_it_reads_check_runs_without_write_permissions():
    """Reading check runs needs `checks: read`; nothing here may write."""
    workflow = _workflow(WORKFLOW)
    permissions = workflow.get("permissions") or {}
    assert permissions.get("contents") == "read"
    assert permissions.get("checks") == "read"
    assert "write" not in " ".join(f"{k}:{v}" for k, v in permissions.items())


def test_it_waits_for_the_check_runs_before_comparing():
    """A comparison made the instant the job starts reports lanes that have not arrived yet."""
    workflow = _workflow(WORKFLOW)
    commands = list(_step_commands(workflow))
    assert any("check-runs" in c for c in commands), "no step polls the commit's check runs"
    script_step = next(i for i, c in enumerate(commands) if SCRIPT in c)
    poll_step = next(i for i, c in enumerate(commands) if "check-runs" in c)
    assert poll_step < script_step, "the script runs before the wait"
