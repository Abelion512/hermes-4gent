"""Score candidate prompts on a task spec; report held-out score and cost.

Two phases, in this order:

1. ``train``    — every candidate is scored on the train split. No held-out data
                  is read here.
2. ``heldout``  — the candidate list is frozen, then each candidate is scored
                  once on every held-out task.

The report never selects a candidate. Held-out scores are reported per candidate
so the choice stays auditable; auto-selecting on held-out would turn the held-out
split into a training set and hide the very optimism this split exists to catch.
Cost (turns/tool calls/seconds) is recorded per candidate per split.

Exit codes: 0 report written, 1 invalid spec, 2 budget exhausted (not a crash).

Usage:
  python3 -m evals.task_spec.runner --spec examples/one.json \\
      --worker fake --answers answers.json --out report.json
  python3 -m evals.task_spec.runner --spec spec.json \\
      --worker module:attr --out report.json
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
from dataclasses import dataclass
from datetime import datetime, UTC

from .spec import (
    SpecError,
    build_prompt,
    grade_task,
    load_spec,
    materialize_fixtures,
    validate_spec,
)

_HERE = os.path.dirname(os.path.abspath(__file__))
if _HERE not in sys.path:
    sys.path.insert(0, _HERE)


class BudgetExceeded(RuntimeError):
    """Worker gave up on a budget ceiling; the runner stops, it does not crash."""


@dataclass
class Budget:
    max_turns: int
    max_tool_calls: int
    max_seconds: float

    @classmethod
    def from_spec(cls, spec):
        b = spec["budget"]
        return cls(
            max_turns=int(b["max_turns"]),
            max_tool_calls=int(b["max_tool_calls"]),
            max_seconds=float(b["max_seconds"]),
        )

    def overridden(self, turns=None, calls=None, seconds=None):
        return Budget(
            max_turns=turns if turns is not None else self.max_turns,
            max_tool_calls=calls if calls is not None else self.max_tool_calls,
            max_seconds=seconds if seconds is not None else self.max_seconds,
        )

    def as_dict(self):
        return {
            "max_turns": self.max_turns,
            "max_tool_calls": self.max_tool_calls,
            "max_seconds": self.max_seconds,
        }


@dataclass
class Cell:
    variant: str
    task: str
    split: str
    answer: str
    score: float
    notes: list
    turns: int
    tool_calls: int
    seconds: float
    status: str  # ok | failed | budget_exhausted | worker_error


def _invoke_worker(worker, prompt, task, workspace):
    """Call a worker and normalise its result.

    Workers are external code: any failure is a failed cell, not a dead run.
    Returns (status, answer, turns, tool_calls, error).
    """
    try:
        out = worker(prompt, task, workspace) or {}
        return (
            "ok",
            out.get("answer") or "",
            int(out.get("turns", 1) or 0),
            int(out.get("tool_calls", 0) or 0),
            None,
        )
    except BudgetExceeded:
        return "budget_exhausted", "", 1, 0, None
    except Exception as exc:  # health: allow BLE001 -- external callable; any exception becomes a failed cell, not a dead run
        return "worker_error", "", 0, 0, f"{type(exc).__name__}: {exc}"


def run_cell(worker, task, variant, budget, workspace, split):
    """Run one (candidate, task) cell in `workspace` and grade the answer."""
    materialize_fixtures(task, workspace)
    prompt = build_prompt(variant, task)
    started = time.time()
    status, answer, turns, tool_calls, error = _invoke_worker(
        worker, prompt, task, workspace
    )
    seconds = round(time.time() - started, 3)

    if status == "ok" and (
        seconds > budget.max_seconds
        or turns > budget.max_turns
        or tool_calls > budget.max_tool_calls
    ):
        status = "budget_exhausted"

    if status == "worker_error":
        score, notes = 0.0, [error or "worker failed"]
    else:
        score, notes = grade_task(task, answer)
    return Cell(
        variant["name"],
        task["id"],
        split,
        answer,
        score,
        notes,
        turns,
        tool_calls,
        seconds,
        status,
    )


def _aggregate(cells, variant_name, split):
    rows = [c for c in cells if c.variant == variant_name and c.split == split]
    scores = [c.score for c in rows]
    return {
        "mean_score": round(statistics.mean(scores), 4) if scores else None,
        "tasks": {
            c.task: {
                "score": c.score,
                "status": c.status,
                "notes": c.notes,
                "turns": c.turns,
                "tool_calls": c.tool_calls,
                "seconds": c.seconds,
            }
            for c in rows
        },
        "cost": {
            "turns": sum(c.turns for c in rows),
            "tool_calls": sum(c.tool_calls for c in rows),
            "seconds": round(sum(c.seconds for c in rows), 3),
        },
        "budget_exhausted": any(c.status == "budget_exhausted" for c in rows),
        "worker_errors": sum(c.status == "worker_error" for c in rows),
    }


def _write(path, report):
    if not path:
        return
    os.makedirs(os.path.dirname(os.path.abspath(path)), exist_ok=True)
    with open(path, "w", encoding="utf-8") as f:
        json.dump(report, f, indent=2, sort_keys=False)
        f.write("\n")


def run_spec(spec_path, worker, out_path=None, budget=None):
    """Run the two phases and return (report, exit_code)."""
    report = {
        "spec": None,
        "generated_at": datetime.now(UTC).isoformat(timespec="seconds"),
        "heldout_used_for_selection": False,
        "selection": "none (no candidate is chosen from held-out scores)",
        "phases": {},
        "budget": None,
        "variants": [],
        "summary": {},
        "ok": False,
        "errors": [],
    }
    try:
        spec = load_spec(spec_path)
    except SpecError as exc:
        report["errors"] = [str(exc)]
        _write(out_path, report)
        return report, 1

    report["spec"] = spec.get("id")
    problems = validate_spec(spec)
    if problems:
        report["errors"] = problems
        _write(out_path, report)
        return report, 1

    budget = budget or Budget.from_spec(spec)
    report["budget"] = budget.as_dict()
    train_ids, heldout_ids = spec["train_ids"], spec["heldout_ids"]
    tasks = {t["id"]: t for t in spec["tasks"]}
    variants = spec["variants"]

    cells = []
    # Phase 1: train only. The worker never sees a held-out task here.
    for variant in variants:
        for task_id in train_ids:
            workspace = tempfile.mkdtemp(prefix="taskspec-train-")
            try:
                cell = run_cell(
                    worker, tasks[task_id], variant, budget, workspace, "train"
                )
            finally:
                shutil.rmtree(workspace, ignore_errors=True)
            cells.append(cell)
    report["phases"]["train"] = "complete"

    # Phase 2: frozen candidates, held-out once each. Held-out is read here and
    # nowhere above, and no score from here influences the candidate list.
    for variant in variants:
        for task_id in heldout_ids:
            workspace = tempfile.mkdtemp(prefix="taskspec-heldout-")
            try:
                cell = run_cell(
                    worker, tasks[task_id], variant, budget, workspace, "heldout"
                )
            finally:
                shutil.rmtree(workspace, ignore_errors=True)
            cells.append(cell)
    report["phases"]["heldout"] = "complete"

    report["variants"] = [
        {
            "name": v["name"],
            "instruction": v["instruction"],
            "train": _aggregate(cells, v["name"], "train"),
            "heldout": _aggregate(cells, v["name"], "heldout"),
        }
        for v in variants
    ]
    heldout_means = [v["heldout"]["mean_score"] for v in report["variants"]]
    report["summary"] = {
        "candidates": len(variants),
        "train_tasks": len(train_ids),
        "heldout_tasks": len(heldout_ids),
        "mean_heldout_score": round(statistics.mean(heldout_means), 4)
        if heldout_means and all(m is not None for m in heldout_means)
        else None,
        "budget_exhausted": any(c.status == "budget_exhausted" for c in cells),
        "worker_errors": sum(c.status == "worker_error" for c in cells),
        "cells": len(cells),
    }
    report["ok"] = True
    _write(out_path, report)
    return report, (2 if report["summary"]["budget_exhausted"] else 0)


def _resolve_worker(spec, answers):
    """`fake` for offline mechanics; `module:attr` for a real model worker."""
    if spec == "fake":
        from .fake_worker import FakeWorker

        return FakeWorker(answers)
    module_name, _, attr = spec.partition(":")
    if not module_name or not attr:
        raise ValueError("--worker must be 'fake' or 'module:attribute'")
    return getattr(importlib.import_module(module_name), attr)


def main(argv=None):
    parser = argparse.ArgumentParser(
        description="Score candidates against a task spec."
    )
    parser.add_argument("--spec", required=True, help="path to the task spec JSON")
    parser.add_argument(
        "--worker",
        default="fake",
        help="'fake' (offline, fixed answers) or 'module:attribute'",
    )
    parser.add_argument(
        "--answers", help="JSON object task id -> answer (required by --worker fake)"
    )
    parser.add_argument("--out", required=True, help="write the JSON report here")
    parser.add_argument(
        "--turns", type=int, default=2, help="fake worker: turns per cell"
    )
    parser.add_argument(
        "--tool-calls", type=int, default=1, help="fake worker: tool calls per cell"
    )
    parser.add_argument("--max-turns", type=int)
    parser.add_argument("--max-tool-calls", type=int)
    parser.add_argument("--max-seconds", type=float)
    args = parser.parse_args(argv)

    answers = json.load(open(args.answers, encoding="utf-8")) if args.answers else {}
    if args.worker == "fake" and not args.answers:
        parser.error("--worker fake requires --answers")
    try:
        worker = _resolve_worker(args.worker, answers)
    except (ImportError, AttributeError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1

    budget = None
    if any(
        v is not None for v in (args.max_turns, args.max_tool_calls, args.max_seconds)
    ):
        try:
            spec = load_spec(args.spec)
            budget = Budget.from_spec(spec).overridden(
                turns=args.max_turns,
                calls=args.max_tool_calls,
                seconds=args.max_seconds,
            )
        except SpecError as exc:
            _write(
                args.out,
                {"spec": None, "ok": False, "errors": [str(exc)], "summary": {}},
            )
            print(f"error: {exc}", file=sys.stderr)
            return 1

    report, code = run_spec(args.spec, worker, args.out, budget=budget)
    summary = report.get("summary") or {}
    print(
        json.dumps(
            {
                "spec": report.get("spec"),
                "ok": report.get("ok", False),
                "errors": report.get("errors", []),
                "mean_heldout_score": summary.get("mean_heldout_score"),
                "budget_exhausted": summary.get("budget_exhausted"),
                "report": args.out,
            },
            indent=2,
        )
    )
    return code


if __name__ == "__main__":
    sys.exit(main())
