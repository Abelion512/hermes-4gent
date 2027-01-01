"""When the fixer is allowed to start at all.

CI finishes for every push, so the `workflow_run` trigger fired for runs that carry no finding: a
green run, or a run on `main`, where there is no pull request to push to. Each one started the fixer
and ended as a red run on a healthy `main`. These tests pin the rule that stops that, on both sides:
the job's `if:` in the workflow, and `should_run` in the script.
"""

from __future__ import annotations

from pathlib import Path

from ruamel.yaml import YAML

from scripts.ci import stronsium_fixer

WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "stronsium-fixer.yml"

# The condition the job carries, written out in full. Compared whole rather than clause by clause:
# a version that joined the two halves with `||` would still contain every clause, and would let a
# green run on a pull request through.
CONDITION = (
    "github.event_name == 'repository_dispatch' || "
    "(github.event.workflow_run.event == 'pull_request' && github.event.workflow_run.conclusion == 'failure')"
)


def _workflow() -> dict:
    return YAML(typ="safe").load(WORKFLOW.read_text(encoding="utf-8"))


def test_a_successful_run_on_main_is_not_a_finding() -> None:
    proceed, why = stronsium_fixer.should_run(
        "workflow_run", {"event": "push", "conclusion": "success", "head_branch": "main"}
    )

    assert proceed is False
    assert "not a pull request" in why


def test_a_failed_run_on_main_is_not_a_finding_either() -> None:
    proceed, why = stronsium_fixer.should_run("workflow_run", {"event": "push", "conclusion": "failure"})

    assert proceed is False
    assert "not a pull request" in why


def test_a_green_pull_request_run_is_not_a_finding() -> None:
    proceed, why = stronsium_fixer.should_run(
        "workflow_run", {"event": "pull_request", "conclusion": "success"}
    )

    assert proceed is False
    assert "not a failure" in why


def test_a_red_pull_request_run_is_a_finding() -> None:
    proceed, _ = stronsium_fixer.should_run("workflow_run", {"event": "pull_request", "conclusion": "failure"})

    assert proceed is True


def test_the_app_dispatch_is_always_a_finding() -> None:
    assert stronsium_fixer.should_run("repository_dispatch", None)[0] is True


def test_an_unrelated_event_is_not_a_finding() -> None:
    assert stronsium_fixer.should_run("push", None)[0] is False


def test_the_job_skips_everything_but_a_red_pull_request_run_or_a_dispatch() -> None:
    condition = " ".join(str(_workflow()["jobs"]["fix"]["if"]).split())

    assert condition == CONDITION


def test_the_later_steps_run_only_when_a_head_was_resolved() -> None:
    steps = _workflow()["jobs"]["fix"]["steps"]
    gated = [step for step in steps if str(step.get("if") or "").strip() == "steps.verify.outputs.head_ref != ''"]

    names = sorted(str(step.get("name")) for step in gated)

    # A list, not a set: two steps that happen to share a name must not collapse into one entry.
    assert names == ["Check out the pull request head", "Fix, commit and push"]
