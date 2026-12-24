"""Guard tests for the draft-PR gate and the single live poller.

A draft PR must not spend runners: the heavy lanes stay out of the pipeline
until the PR is marked ready. The guard is written as
``github.event_name != 'pull_request' || github.event.pull_request.draft == false``
so push, workflow_call and dispatch keep the behaviour they had (the
``pull_request`` context is null there and the guard is true).

These tests read the workflow files themselves, so a lane that loses either its
trigger or its guard fails here instead of in a queue an hour later.
"""

import importlib.util
from pathlib import Path

import yaml

WORKFLOWS = Path(__file__).resolve().parents[2] / ".github" / "workflows"

# The heavy lanes: Python tests, the OS/desktop lanes that call them, the flake
# check and the image build.
HEAVY_JOBS = {
    "ci.yaml": ("tests", "tests-os"),
    "nix.yml": ("flake-check",),
    "docker.yml": ("build",),
}

DRAFT_GUARD = "github.event_name != 'pull_request' || github.event.pull_request.draft == false"

# Lanes that are selected by event instead of by lane. tests-os is here because every
# job in tests-os.yml carries ``github.event_name != 'pull_request'``: on a pull request
# or a push the lane could only ever be a skipped run, and the required-checks gate
# counted that skip as a failure (PR #628). Its condition is the event clause alone,
# which is stricter than the draft guard - the lane never runs on a pull request at
# all - and ``needs.detect.outputs.*`` no longer applies to it.
EVENT_SELECTED = {
    "ci.yaml": {"tests-os": "inputs.release == true || github.event_name == 'workflow_dispatch'"},
}


def _load(name):
    return yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8"))


def test_heavy_lanes_stay_out_of_a_draft_pr():
    for workflow, jobs in HEAVY_JOBS.items():
        doc = _load(workflow)
        for job in jobs:
            condition = doc["jobs"][job].get("if") or ""
            if job in EVENT_SELECTED.get(workflow, {}):
                # Stricter than the draft guard: this lane never runs on a pull request.
                assert "pull_request" not in condition, f"{workflow}:{job} runs on a pull request: {condition!r}"
                continue
            assert DRAFT_GUARD in condition, f"{workflow}:{job} lost its draft guard: {condition!r}"


def test_the_guard_keeps_every_non_pull_request_event_running():
    """``event_name != 'pull_request'`` is what keeps push/release/dispatch intact."""
    for workflow, jobs in HEAVY_JOBS.items():
        doc = _load(workflow)
        for job in jobs:
            condition = doc["jobs"][job]["if"]
            if job in EVENT_SELECTED.get(workflow, {}):
                assert EVENT_SELECTED[workflow][job] in condition, (
                    f"{workflow}:{job} must stay selected by its event clause: {condition!r}"
                )
                continue
            assert condition.startswith("(" + DRAFT_GUARD + ")"), (
                f"{workflow}:{job} must test the event name first, so a push or a "
                f"release run never reads a missing pull_request context: {condition!r}"
            )


def test_no_heavy_lane_lost_its_own_condition():
    """The guard is prepended; the lane's own selection logic must survive it."""
    tests_job = _load("ci.yaml")["jobs"]["tests"]["if"]
    assert "needs.detect.outputs.python == 'true'" in tests_job
    assert "needs.detect.outputs.e2e == 'true'" in tests_job
    assert "needs.detect.outputs.e2e_upgrade == 'true'" in tests_job
    # tests-os no longer selects by lane: its contract is the event clause, which the two
    # tests above hold it to. The lane must not keep a detect condition the required-checks
    # gate will not honour - that mismatch is what PR #628 fixes.
    os_job = _load("ci.yaml")["jobs"]["tests-os"]["if"]
    assert "outputs." not in os_job
    assert "needs.mode.result == 'success'" in _load("docker.yml")["jobs"]["build"]["if"]


def test_each_heavy_workflow_still_triggers_on_pull_request():
    for workflow in HEAVY_JOBS:
        doc = _load(workflow)
        triggers = doc[True] if True in doc else doc.get("on")
        assert "pull_request" in triggers, f"{workflow} no longer runs on pull_request"


def test_one_poller_at_a_time_and_a_running_one_is_never_cut():
    doc = _load("ci-review-comment.yml")
    concurrency = doc["concurrency"]
    assert concurrency["group"] == "ci-review-comment"
    assert concurrency["cancel-in-progress"] is False
