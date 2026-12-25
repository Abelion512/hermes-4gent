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
