"""Which ci.yaml runs a newer run on the same group may cancel.

The real ``concurrency`` block is evaluated with the repo's Actions-expression
evaluator for each way the workflow starts. A re-dispatch on a fix/debug branch
replaces the stale run instead of queuing behind it; main and stable-release
runs are never cancelled.
"""
from pathlib import Path

import pytest
from ruamel.yaml import YAML

from tests.ci import _gha_expr as gha

CI = Path(__file__).resolve().parents[2] / ".github/workflows/ci.yaml"


def _ctx(event: str, ref: str, release: bool = False) -> dict:
    return {"github": {"event_name": event, "ref": ref, "run_id": "1",
                       "event": {"pull_request": {"number": "7"}}},
            "inputs": {"release": release}}


def _block() -> dict:
    return YAML(typ="base").load(CI.read_text(encoding="utf-8"))["concurrency"]


def _cancels(event: str, ref: str, release: bool = False) -> bool:
    return gha.truthy(gha.render(_block()["cancel-in-progress"], _ctx(event, ref, release)))


def _group(event: str, ref: str, release: bool = False) -> str:
    return gha.render(_block()["group"], _ctx(event, ref, release))


@pytest.mark.parametrize(("event", "ref", "release", "cancels"), [
    ("pull_request", "refs/pull/7/merge", False, True),
    ("workflow_dispatch", "refs/heads/fix/some-branch", False, True),
    ("workflow_dispatch", "refs/heads/main", False, False),
    ("push", "refs/heads/main", False, False),
    ("workflow_call", "refs/heads/main", True, False),
    ("workflow_dispatch", "refs/heads/fix/some-branch", True, False),
    ("workflow_dispatch", "refs/tags/v0.23.1", False, False),
])
def test_only_pr_and_side_branch_dispatch_runs_are_superseded(event, ref, release, cancels):
    assert _cancels(event, ref, release) is cancels


def test_a_main_run_never_queues_behind_a_stuck_main_run():
    """Main has its own group, so a run parked on main cannot block the next one.

    ``ci-refs/heads/main`` wedged for hours once (a run waiting on a runner
    label that no longer exists); every later main run queued behind it.
    """
    assert _group("push", "refs/heads/main") == "ci-v2-main-v2"
    assert _group("workflow_dispatch", "refs/heads/main") == "ci-v2-main-v2"
    assert _group("push", "refs/heads/fix/some-branch") == "ci-v2-refs/heads/fix/some-branch"
    assert _group("pull_request", "refs/pull/7/merge") == "ci-v2-7"
    assert _group("workflow_call", "refs/heads/main", release=True) == "ci-v2-1"
