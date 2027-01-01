"""Behaviour tests for the runner guard's view of when a workflow reaches main.

``fires_on_main_push`` decides whether a workflow's labels are the guard's business. A
``branches`` list names the branches it runs on; a ``branches-ignore`` list names the ones it
does not, so reading the two the same way inverted both cases: `branches-ignore: [main]` was
reported as reaching main, and `branches-ignore: [gh-pages]` escaped the guard while it does.
"""

from __future__ import annotations

import importlib.util
from pathlib import Path

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "ci" / "check_workflow_runners.py"
_spec = importlib.util.spec_from_file_location("check_workflow_runners", SCRIPT)
guard = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(guard)

fires_on_main_push = guard.fires_on_main_push


def _doc(push):
    return {"on": {"push": push}}


def test_push_without_a_filter_reaches_main():
    assert fires_on_main_push(_doc(None)) is True
    assert fires_on_main_push(_doc({})) is True


def test_a_branch_list_names_the_branches_it_runs_on():
    assert fires_on_main_push(_doc({"branches": ["main"]})) is True
    assert fires_on_main_push(_doc({"branches": "main"})) is True
    assert fires_on_main_push(_doc({"branches": ["gh-pages"]})) is False


def test_an_ignore_list_names_the_branches_it_does_not_run_on():
    assert fires_on_main_push(_doc({"branches-ignore": ["main"]})) is False
    assert fires_on_main_push(_doc({"branches-ignore": "main"})) is False
    assert fires_on_main_push(_doc({"branches-ignore": ["gh-pages"]})) is True
    assert fires_on_main_push(_doc({"branches-ignore": ["**"]})) is False


def test_a_workflow_without_a_push_trigger_never_reaches_main():
    assert fires_on_main_push({"on": {"pull_request": None}}) is False
    assert fires_on_main_push({"on": "workflow_dispatch"}) is False
    assert fires_on_main_push(None) is False


# -- workflow_run: the trigger graph the first version of this guard missed.

def _scope(tmp_path, workflows):
    """Run the guard's scope() over a scratch workflow tree."""
    directory = tmp_path / ".github" / "workflows"
    directory.mkdir(parents=True)
    for name, body in workflows.items():
        (directory / name).write_text(body, encoding="utf-8")
    documents, texts = guard.collect_workflows(tmp_path)
    return guard.scope(documents, texts), documents


def test_a_workflow_run_downstream_of_a_pull_request_workflow_is_in_scope(tmp_path):
    scope, documents = _scope(tmp_path, {
        "ci.yml": "name: CI\non:\n  pull_request:\njobs:\n  a:\n    runs-on: ubuntu-24.04\n",
        "comment.yml": "name: CI review comment\non:\n  workflow_run:\n    workflows: [CI]\n    types: [in_progress]\njobs:\n  c:\n    runs-on: blacksmith-2vcpu-ubuntu-2404\n",
    })
    assert scope == ["ci.yml", "comment.yml"]
    assert [job for name, job, _label, _kind in guard.find_violations(documents, scope)] == ["c"]


def test_a_workflow_run_chain_is_followed(tmp_path):
    scope, documents = _scope(tmp_path, {
        "relay.yml": "name: Relay\non:\n  pull_request:\njobs:\n  r:\n    runs-on: ubuntu-24.04\n",
        "tier.yml": "name: Trusted tier\non:\n  workflow_run:\n    workflows: [Relay]\n    types: [completed]\njobs:\n  t:\n    runs-on: blacksmith-2vcpu-ubuntu-2404\n",
        "after.yml": "name: After tier\non:\n  workflow_run:\n    workflows: [Trusted tier]\n    types: [completed]\njobs:\n  x:\n    runs-on: blacksmith-2vcpu-ubuntu-2404\n",
    })
    assert scope == ["after.yml", "relay.yml", "tier.yml"]
    assert len(guard.find_violations(documents, scope)) == 2


def test_a_workflow_run_downstream_of_a_release_only_workflow_stays_out_of_scope(tmp_path):
    scope, _documents = _scope(tmp_path, {
        "release.yml": "name: Stable Release\non:\n  workflow_dispatch:\njobs:\n  p:\n    runs-on: blacksmith-4vcpu-ubuntu-2404\n",
        "publish.yml": "name: Publish\non:\n  workflow_run:\n    workflows: [Stable Release]\n    types: [completed]\njobs:\n  q:\n    runs-on: blacksmith-4vcpu-ubuntu-2404\n",
    })
    assert scope == []


def test_the_repository_tree_passes_its_own_guard():
    """The three workflow_run workflows that queued forever after every CI run are covered."""
    assert guard.main(["--root", str(SCRIPT.parents[2])]) == 0
