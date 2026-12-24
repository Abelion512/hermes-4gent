"""Run the novel-task battery with a fixed per-task budget and report cost.

Each attempt gets a fresh workspace with the task fixtures and a budget
(max_turns / max_tool_calls / max_seconds). The harness enforces the ceiling
after the attempt and records ``budget_exhausted``; a real worker should raise
``BudgetExceeded`` to stop early. Attempts continue after a failure or error up
to ``max_attempts``; a budget breach stops immediately, because retrying cannot
raise a ceiling.

Exit codes: 0 every task passed, 1 at least one task failed/errored without a
budget breach, 2 budget exhausted (never a traceback).

Worker protocol: worker(task, ctx) -> dict | None, where ctx has ``workspace``
(str), ``final_answer`` (str, writable), ``tool_calls`` (list, append-only) and
``attempt`` (int). Return an optional dict with ``answer``, ``turns``,
``tool_calls``; the harness falls back to ``ctx["final_answer"]`` and counts
``ctx["tool_calls"]`` when the worker returns nothing.

Usage:
  python3 -m evals.novel_tasks.runner --worker fake --script script.json --out out/
"""

from __future__ import annotations

import argparse
import importlib
import json
import os
import shutil
import statistics
import sys
import tempfile
import time
from collections.abc import Iterable, Mapping
from dataclasses import dataclass
from pathlib import Path
from typing import Any

from . import tasks as taskmod

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)

DEFAULT_BUDGET: dict[str, int | float] = {"max_turns": 12, "max_tool_calls": 40, "max_seconds": 300.0}
DEFAULT_MAX_ATTEMPTS = 3
PASS_THRESHOLD = 1.0


class BudgetExceeded(RuntimeError):
    """The worker hit a ceiling and stopped itself."""


@dataclass(frozen=True)
class Budget:
    max_turns: int
    max_tool_calls: int
    max_seconds: float

    @classmethod
    def parse(cls, data, base=None):
        merged = {**(base or DEFAULT_BUDGET), **(data or {})}
        try:
            turns = int(merged["max_turns"])
            calls = int(merged["max_tool_calls"])
            seconds = float(merged["max_seconds"])
        except (KeyError, TypeError, ValueError) as exc:
            raise ValueError(f"invalid budget {merged}: {exc}") from exc
        if turns < 1 or calls < 1 or seconds <= 0:
            raise ValueError(f"invalid budget {merged}")
        return cls(max_turns=turns, max_tool_calls=calls, max_seconds=seconds)

    def as_dict(self):
        return {
            "max_turns": self.max_turns,
            "max_tool_calls": self.max_tool_calls,
            "max_seconds": self.max_seconds,
        }


@dataclass
class Attempt:
    attempt: int
    status: str  # ok | failed | budget_exhausted | worker_error
    score: float
    turns: int
    tool_calls: int
    seconds: float
    failure_class: str | None
    notes: list

    @property
    def passed(self):
        return self.status == "ok" and self.score >= PASS_THRESHOLD

    def as_dict(self):
        return {
            "attempt": self.attempt,
            "status": self.status,
            "score": self.score,
            "turns": self.turns,
            "tool_calls": self.tool_calls,
            "seconds": self.seconds,
            "failure_class": self.failure_class,
            "notes": self.notes,
        }


@dataclass
class TaskResult:
    task: str
    attempts: list
    best_score: float
    passed: bool
    status: str  # passed | failed | budget_exhausted
    totals: dict

    def as_dict(self):
        return {
            "task": self.task,
            "status": self.status,
            "passed": self.passed,
            "best_score": self.best_score,
            "attempts": [a.as_dict() for a in self.attempts],
            "totals": self.totals,
        }


def _apply_fixtures(task, workspace):
    fixtures = task.get("fixtures")
    if callable(fixtures):
        fixtures(workspace)
    elif fixtures:
        for rel, content in fixtures.items():
            dest = os.path.join(workspace, rel)
            parent = os.path.dirname(dest)
            if parent:
                os.makedirs(parent, exist_ok=True)
            with open(dest, "w", encoding="utf-8") as f:
                f.write(content)


def _run_worker(worker, task, ctx):
    """Invoke a worker, returning (status, turns, tool_calls, failure_class).

    Workers are external code: any failure becomes a worker_error attempt.
    """
    try:
        out = worker(task, ctx) or {}
        ctx["final_answer"] = out.get("answer") or ctx["final_answer"] or ""
        turns = int(out.get("turns", 1) or 0)
        tool_calls = int(out.get("tool_calls", len(ctx["tool_calls"])) or 0)
        return "ok", turns, tool_calls, None
    except BudgetExceeded:
        return "budget_exhausted", 1, 0, "budget"
    except Exception as exc:  # health: allow BLE001 -- external callable; any exception becomes a failed attempt, not a dead run
        return "worker_error", 1, 0, f"{type(exc).__name__}: {exc}"


def _grade(task, ctx):
    """Return (passed, score, notes) for a completed attempt.

    A broken grader is a failed attempt, not a dead run.
    """
    try:
        score, notes = task["grade"](ctx)
    except Exception as exc:  # health: allow BLE001 -- external grader; a raising grader becomes a failed attempt, not a dead run
        return False, 0.0, [f"grader crashed: {type(exc).__name__}: {exc}"]
    return score >= PASS_THRESHOLD, score, notes


def run_cell(worker, task, budget, workspace, attempt):
    """Run one attempt in a fresh workspace and grade the result."""
    _apply_fixtures(task, workspace)
    ctx = {
        "workspace": str(workspace),
        "final_answer": "",
        "tool_calls": [],
        "attempt": attempt,
    }
    started = time.time()
    status, turns, tool_calls, failure_class = _run_worker(worker, task, ctx)
    seconds = round(time.time() - started, 3)

    if status == "ok":
        if seconds > budget.max_seconds:
            status, failure_class = "budget_exhausted", "max_seconds"
        elif turns > budget.max_turns:
            status, failure_class = "budget_exhausted", "max_turns"
        elif tool_calls > budget.max_tool_calls:
            status, failure_class = "budget_exhausted", "max_tool_calls"

    if status == "ok":
        passed, score, notes = _grade(task, ctx)
        status = "ok" if passed else "failed"
    else:
        score, notes = 0.0, [failure_class or "attempt did not complete"]

    return Attempt(
        attempt=attempt,
        status=status,
        score=score,
        turns=turns,
        tool_calls=tool_calls,
        seconds=seconds,
        failure_class=failure_class,
        notes=notes,
    )


def run_task(task, worker, budget, max_attempts, root):
    """Run one task up to max_attempts, stopping on a budget breach or pass."""
    attempts = []
    for index in range(1, max_attempts + 1):
        workspace = root / task["id"] / f"attempt-{index}"
        workspace.mkdir(parents=True, exist_ok=True)
        attempt = run_cell(worker, task, budget, workspace, index)
        attempts.append(attempt)
        if attempt.status == "budget_exhausted" or attempt.passed:
            break
    best = max(a.score for a in attempts)
    passed = any(a.passed for a in attempts)
    if any(a.status == "budget_exhausted" for a in attempts):
        status = "budget_exhausted"
    else:
        status = "passed" if passed else "failed"
    totals = {
        "turns": sum(a.turns for a in attempts),
        "tool_calls": sum(a.tool_calls for a in attempts),
        "seconds": round(sum(a.seconds for a in attempts), 3),
    }
    return TaskResult(task["id"], attempts, best, passed, status, totals)


def run_all(
    tasks: Iterable[Mapping[str, Any]],
    worker,
    budget=None,
    max_attempts=DEFAULT_MAX_ATTEMPTS,
    out_dir=None,
    task_ids=None,
    model="unconfigured",
):
    """Run selected tasks and return the report dict (also written to out_dir/report.json)."""
    if task_ids is not None:
        unknown = [i for i in task_ids if i not in taskmod.TASKS_BY_ID]
        if unknown:
            raise ValueError(f"unknown task ids: {unknown}")
        tasks = [taskmod.TASKS_BY_ID[i] for i in task_ids]

    cli_budget = Budget.parse(budget) if budget else None
    root = Path(out_dir) if out_dir else Path(tempfile.mkdtemp(prefix="novel-tasks-"))
    results = []
    task_budgets = {}
    try:
        for task in tasks:
            merged: dict[str, Any] = dict(DEFAULT_BUDGET)
            merged.update(task.get("budget") or {})
            if cli_budget is not None:
                merged.update(cli_budget.as_dict())
            task_budget = Budget.parse(merged)
            task_budgets[task["id"]] = task_budget.as_dict()
            results.append(run_task(task, worker, task_budget, max_attempts, root))

        passed = sum(r.passed for r in results)
        budget_exhausted = any(r.status == "budget_exhausted" for r in results)
        report = {
            "model": model,
            "budget": cli_budget.as_dict() if cli_budget else DEFAULT_BUDGET,
            "task_budgets": task_budgets,
            "max_attempts": max_attempts,
            "pass_threshold": PASS_THRESHOLD,
            "tasks": [r.as_dict() for r in results],
            "summary": {
                "tasks": len(results),
                "passed": passed,
                "mean_score": round(statistics.mean([r.best_score for r in results]), 4)
                if results
                else None,
                "attempts_until_success": {
                    r.task: next((a.attempt for a in r.attempts if a.passed), None)
                    for r in results
                },
                "total_turns": sum(r.totals["turns"] for r in results),
                "total_tool_calls": sum(r.totals["tool_calls"] for r in results),
                "total_seconds": round(sum(r.totals["seconds"] for r in results), 3),
                "budget_exhausted": budget_exhausted,
            },
        }
        report["exit_code"] = (
            2 if budget_exhausted else (0 if passed == len(results) else 1)
        )
        if out_dir:
            out = Path(out_dir)
            out.mkdir(parents=True, exist_ok=True)
            with open(out / "report.json", "w", encoding="utf-8") as f:
                json.dump(report, f, indent=2)
                f.write("\n")
        return report
    finally:
        if not out_dir:
            shutil.rmtree(root, ignore_errors=True)


def _resolve_worker(spec, script):
    """`fake` with a JSON script, or `module:attribute` for a real worker."""
    if spec == "fake":
        from .fake_worker import ScriptedWorker

        return ScriptedWorker(script)
    module_name, _, attr = spec.partition(":")
    if not module_name or not attr:
        raise ValueError("--worker must be 'fake' or 'module:attribute'")
    return getattr(importlib.import_module(module_name), attr)


def _positive_int(value):
    number = int(value)
    if number < 1:
        raise argparse.ArgumentTypeError("must be a positive integer")
    return number


def _positive_float(value):
    number = float(value)
    if number <= 0:
        raise argparse.ArgumentTypeError("must be positive")
    return number


def main(argv=None):
    parser = argparse.ArgumentParser(description="Run the novel-task battery.")
    parser.add_argument(
        "--worker",
        required=True,
        help="'fake' with --script, or 'module:attribute' for a real worker",
    )
    parser.add_argument(
        "--script", help="JSON task id -> [per-attempt behaviours] (fake worker)"
    )
    parser.add_argument("--tasks", help="comma-separated task ids (default: all)")
    parser.add_argument(
        "--out", default="novel_tasks_report", help="directory for report.json"
    )
    parser.add_argument(
        "--max-attempts", type=_positive_int, default=DEFAULT_MAX_ATTEMPTS
    )
    parser.add_argument("--max-turns", type=_positive_int)
    parser.add_argument("--max-tool-calls", type=_positive_int)
    parser.add_argument("--max-seconds", type=_positive_float)
    parser.add_argument(
        "--model", default=os.environ.get("NOVEL_TASK_MODEL", "unconfigured")
    )
    args = parser.parse_args(argv)

    script = json.load(open(args.script, encoding="utf-8")) if args.script else {}
    if args.worker == "fake" and not args.script:
        parser.error("--worker fake requires --script")
    try:
        worker = _resolve_worker(args.worker, script)
    except (ImportError, AttributeError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    task_ids = args.tasks.split(",") if args.tasks else None
    budget = None
    if any(
        v is not None for v in (args.max_turns, args.max_tool_calls, args.max_seconds)
    ):
        budget = {
            key: value
            for key, value in {
                "max_turns": args.max_turns,
                "max_tool_calls": args.max_tool_calls,
                "max_seconds": args.max_seconds,
            }.items()
            if value is not None
        }

    try:
        report = run_all(
            taskmod.TASKS,
            worker,
            budget=budget,
            max_attempts=args.max_attempts,
            out_dir=args.out,
            task_ids=task_ids,
            model=args.model,
        )
    except ValueError as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    for entry in report["tasks"]:
        for attempt in entry["attempts"]:
            print(
                f"{entry['task']} attempt={attempt['attempt']} status={attempt['status']} "
                f"score={attempt['score']:.2f} turns={attempt['turns']} "
                f"tool_calls={attempt['tool_calls']} seconds={attempt['seconds']:.2f} "
                f"failure_class={attempt['failure_class']}"
            )
    summary = report["summary"]
    print(
        json.dumps(
            {
                "summary": summary,
                "exit_code": report["exit_code"],
                "report": os.path.join(args.out, "report.json"),
            },
            indent=2,
        )
    )
    return report["exit_code"]


if __name__ == "__main__":
    sys.exit(main())
