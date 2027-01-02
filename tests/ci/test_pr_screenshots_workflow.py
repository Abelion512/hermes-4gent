"""The PR screenshots workflow stays manual, read-only and safe with dispatch inputs.

The screenshots job builds and photographs a caller-named commit, so the one
manual trigger must not become a push job, its token must stay read-only, and
the dispatch inputs must never reach a shell through expression interpolation.
The tooling checkout has its own contract: it comes from the workflow's commit
so an older pull request head can still be photographed.
"""
from __future__ import annotations

import re
from pathlib import Path

import pytest
from ruamel.yaml import YAML

from tests.ci import workflow_steps

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "pr-screenshots.yml"
PINNED = re.compile(r"^[0-9a-f]{40}$")


def load() -> dict:
    return YAML(typ="safe").load(WORKFLOW.read_text(encoding="utf-8"))


def steps_by_name() -> dict[str, dict]:
    return {step.get("name"): step for step in load()["jobs"]["screenshots"]["steps"]}


def test_the_workflow_is_manual_only_with_the_documented_inputs():
    document = load()
    triggers = document["on"]
    assert set(triggers) == {"workflow_dispatch"}
    inputs = triggers["workflow_dispatch"]["inputs"]
    assert set(inputs) == {"pr", "ref", "cases", "settle"}
    assert inputs["pr"]["required"] is True
    assert inputs["ref"]["required"] is True
    assert inputs["cases"]["default"] == ""
    assert inputs["settle"]["default"] == "9000"
    assert document["permissions"] == {"contents": "read"}
    assert document["concurrency"] == {
        "group": "pr-screenshots-${{ inputs.pr }}",
        "cancel-in-progress": True,
    }


def test_the_job_is_bounded_and_its_actions_are_pinned():
    job = load()["jobs"]["screenshots"]
    assert job["runs-on"] == "ubuntu-24.04"
    assert job["timeout-minutes"] == 45
    for step in job["steps"]:
        uses = step.get("uses")
        if not uses or uses.startswith("./"):
            continue
        action, _, ref = uses.partition("@")
        assert PINNED.match(ref.split()[0]), f"{action} is not pinned to a full commit: {ref}"


def test_no_run_step_expands_an_expression_into_shell_text():
    for step in load()["jobs"]["screenshots"]["steps"]:
        run = step.get("run")
        if run is None:
            continue
        assert "${{" not in run, f"step {step.get('name')!r} interpolates an expression into bash"


def test_the_target_and_tooling_checkouts_are_separate():
    checkouts = [step for step in load()["jobs"]["screenshots"]["steps"] if workflow_steps.is_checkout(step)]
    assert len(checkouts) == 2
    target, tooling = checkouts
    assert target["with"]["ref"] == "${{ inputs.ref }}"
    assert tooling["with"]["ref"] == "${{ github.sha }}"
    assert tooling["with"]["path"] == ".pr-screenshots-tools"
    sparse = tooling["with"]["sparse-checkout"]
    assert "scripts/ci/pr_screenshots.mjs" in sparse
    assert "scripts/ci/openai_stub.mjs" in sparse
    assert tooling["with"]["persist-credentials"] is False


def test_background_processes_are_checked_and_stopped():
    steps = steps_by_name()
    stub = steps["Start a local OpenAI-compatible stub"]["run"]
    assert "never answered" in stub
    assert "exit 1" in stub
    gateway = steps["Start the gateway that serves the webapp"]["run"]
    assert 'export HERMES_HOME="$RUNNER_TEMP/hermes-home"' in gateway
    assert 'if ! kill -0 "$gateway_pid"' in gateway
    assert "gateway never served the webapp" in gateway
    stop = steps["Stop the stub and the gateway"]
    assert stop["if"] == "always()"
    assert "gateway openai-stub" in stop["run"]
    capture = steps["Capture full-page screenshots"]["run"]
    assert 'if [ ! -f "$INPUT_CASES" ]' in capture
    assert "pr_screenshots.mjs" in capture
    upload = steps["Upload screenshots"]
    assert upload["if"] == "always()"
    assert upload["uses"].startswith("actions/upload-artifact@")


VALID = next(
    step for step in load()["jobs"]["screenshots"]["steps"]
    if step.get("id") == "head"
)


def test_head_step_names_the_run_from_the_checked_out_commit():
    outputs, calls = workflow_steps._run(VALID, {"inputs": {"pr": "123"}}, ROOT)
    assert len(outputs["sha"]) == 40
    assert outputs["short"] == outputs["sha"][:8]
    assert outputs["name"] == f"pr123-{outputs['sha'][:8]}"
    assert calls == []


@pytest.mark.parametrize("pr", ["", "abc", "12a", "0", "-1", "1 2", "../12", "1; touch pwned"])
def test_head_step_rejects_a_pr_number_that_is_not_a_positive_integer(pr, tmp_path):
    with pytest.raises(AssertionError) as failure:
        workflow_steps._run(VALID, {"inputs": {"pr": pr}}, tmp_path)
    message = str(failure.value)
    assert "pr must be a positive pull request number" in message
    assert not (tmp_path / "pwned").exists()
