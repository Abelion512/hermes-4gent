"""Mechanics for evals/novel_tasks: attempts, budgets, exit codes, contamination.

Offline: a scripted fake worker or a test-double solution stands in for the
model, so these tests cover attempt counting, budget exits and report shape —
not task quality.
"""

from __future__ import annotations

import json
import subprocess
import sys
import tarfile
from pathlib import Path

import pytest

from evals.novel_tasks import tasks as taskmod
from evals.novel_tasks.fake_worker import ScriptedWorker
from evals.novel_tasks.runner import run_all

ROOT = Path(__file__).resolve().parents[2]
SCRIPT_PATH = ROOT / "evals" / "novel_tasks" / "example_script.json"


def _solve_csv_drop_invalid_rows(ctx, ws):
    (ws / "clean.csv").write_text("id,item,qty\n1,pen,2\n5,clip,7\n", encoding="utf-8")
    ctx["final_answer"] = "2"


def _solve_log_unique_error(ctx, ws):
    ctx["final_answer"] = (
        "2026-01-01T01:02:03 ERROR E-4471 disk_full token=ZZ-9131 path=/var/log/app"
    )


def _solve_batch_rename_by_rule(ctx, ws):
    (ws / "inbox" / "invoice-draft.txt").write_text("invoice body\n", encoding="utf-8")
    (ws / "inbox" / "weekly-report.txt").write_text("weekly body\n", encoding="utf-8")
    (ws / "inbox" / "notes.txt").write_text("notes\n", encoding="utf-8")
    (ws / "manifest.csv").write_text(
        "old,new\n"
        "Invoice Draft.TXT,invoice-draft.txt\n"
        "Weekly Report.TXT,weekly-report.txt\n"
        "notes.txt,notes.txt\n",
        encoding="utf-8",
    )
    ctx["final_answer"] = "3"


def _solve_dedupe_contacts(ctx, ws):
    (ws / "unique.csv").write_text(
        "name,email,phone\nAnn Lee,ann@example.com,111\nBob Smith,bob@example.com,333\n",
        encoding="utf-8",
    )
    ctx["final_answer"] = "2"


def _solve_repair_manifest_json(ctx, ws):
    (ws / "manifest.json").write_text(
        '{"release": "1.4.0", "files": 3, "notes": "ship it"}', encoding="utf-8"
    )
    ctx["final_answer"] = "1.4.0"


def _solve_archive_with_exclusions(ctx, ws):
    with tarfile.open(ws / "release.tar.gz", "w:gz") as tf:
        for name in ("a.txt", "b.txt", "sub/d.txt"):
            tf.add(ws / "build" / name, arcname=name)
    ctx["final_answer"] = "3"


_SOLVERS = {
    "csv_drop_invalid_rows": _solve_csv_drop_invalid_rows,
    "log_unique_error": _solve_log_unique_error,
    "batch_rename_by_rule": _solve_batch_rename_by_rule,
    "dedupe_contacts": _solve_dedupe_contacts,
    "repair_manifest_json": _solve_repair_manifest_json,
    "archive_with_exclusions": _solve_archive_with_exclusions,
}


def solution_worker(task, ctx):
    """Deterministic correct solution for every task; a test double, not a model."""
    solver = _SOLVERS.get(task["id"])
    if solver is None:
        raise AssertionError(f"unexpected task {task['id']!r}")
    solver(ctx, Path(ctx["workspace"]))
    ctx["tool_calls"].append({"name": "solution", "args": {}})
    return {
        "answer": ctx["final_answer"],
        "turns": 3,
        "tool_calls": len(ctx["tool_calls"]),
    }


def noisy_worker(task, ctx):
    """Always over the tool-call ceiling, for budget tests."""
    for _ in range(3):
        ctx["tool_calls"].append({"name": "x", "args": {}})
    ctx["final_answer"] = ""
    return {"answer": "", "turns": 1, "tool_calls": len(ctx["tool_calls"])}


def cli(script_path, out_dir, *extra):
    return [
        sys.executable,
        "-m",
        "evals.novel_tasks.runner",
        "--worker",
        "fake",
        "--script",
        str(script_path),
        "--out",
        str(out_dir),
        *extra,
    ]


def test_all_six_tasks_pass_and_report_separates_score_from_cost(tmp_path):
    report = run_all(taskmod.TASKS, solution_worker, out_dir=tmp_path)

    assert report["exit_code"] == 0, json.dumps(
        [
            {
                "task": e["task"],
                "status": e["status"],
                "notes": e["attempts"][0]["notes"],
            }
            for e in report["tasks"]
        ],
        indent=1,
    )
    assert report["summary"]["passed"] == 6
    assert report["summary"]["mean_score"] == 1.0
    assert report["summary"]["budget_exhausted"] is False
    assert all(v == 1 for v in report["summary"]["attempts_until_success"].values())
    assert report["summary"]["total_turns"] > 0
    assert report["summary"]["total_tool_calls"] > 0
    assert report["summary"]["total_seconds"] >= 0

    written = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    for entry in written["tasks"]:
        assert set(entry) == {
            "task",
            "status",
            "passed",
            "best_score",
            "attempts",
            "totals",
        }
        attempt = entry["attempts"][0]
        assert set(attempt) == {
            "attempt",
            "status",
            "score",
            "turns",
            "tool_calls",
            "seconds",
            "failure_class",
            "notes",
        }
        assert attempt["status"] == "ok" and attempt["score"] == 1.0


def test_attempts_until_success_counted(tmp_path):
    script = json.loads(SCRIPT_PATH.read_text(encoding="utf-8"))
    report = run_all(
        taskmod.TASKS,
        ScriptedWorker(script),
        out_dir=tmp_path,
        task_ids=["csv_drop_invalid_rows"],
    )

    csv_entry = report["tasks"][0]
    assert [a["status"] for a in csv_entry["attempts"]] == [
        "worker_error",
        "failed",
        "ok",
    ]
    assert csv_entry["best_score"] == 1.0
    assert csv_entry["passed"] is True
    assert report["summary"]["attempts_until_success"]["csv_drop_invalid_rows"] == 3
    assert report["summary"]["total_turns"] == sum(
        a["turns"] for a in csv_entry["attempts"]
    )


def test_budget_exhaustion_exits_2_and_stops_retries(tmp_path):
    script = {"csv_drop_invalid_rows": [{"answer": "2", "tool_calls": 5}]}
    script_path = tmp_path / "script.json"
    script_path.write_text(json.dumps(script), encoding="utf-8")

    report = run_all(
        taskmod.TASKS,
        ScriptedWorker(script),
        out_dir=tmp_path,
        task_ids=["csv_drop_invalid_rows"],
        budget={"max_tool_calls": 2},
    )

    assert report["exit_code"] == 2
    assert report["summary"]["budget_exhausted"] is True
    attempt = report["tasks"][0]["attempts"][0]
    assert attempt["status"] == "budget_exhausted"
    assert attempt["failure_class"] == "max_tool_calls"
    assert len(report["tasks"][0]["attempts"]) == 1  # a budget breach stops retries


def test_budget_ceiling_also_ends_the_task(tmp_path):
    report = run_all(
        taskmod.TASKS,
        ScriptedWorker({"csv_drop_invalid_rows": [{"answer": "2", "turns": 99}]}),
        out_dir=tmp_path,
        task_ids=["csv_drop_invalid_rows"],
        max_attempts=3,
    )
    assert report["exit_code"] == 2
    assert len(report["tasks"][0]["attempts"]) == 1
    assert report["tasks"][0]["attempts"][0]["failure_class"] == "max_turns"


def test_failures_exit_1_and_are_not_budget(tmp_path):
    script = {"csv_drop_invalid_rows": [{"error": "boom"}, {"answer": "wrong"}]}
    report = run_all(
        taskmod.TASKS,
        ScriptedWorker(script),
        out_dir=tmp_path,
        task_ids=["csv_drop_invalid_rows"],
        max_attempts=2,
    )

    assert report["exit_code"] == 1
    assert report["summary"]["budget_exhausted"] is False
    assert [a["status"] for a in report["tasks"][0]["attempts"]] == [
        "worker_error",
        "failed",
    ]
    assert report["tasks"][0]["attempts"][0]["failure_class"].startswith(
        "ScriptedWorkerError"
    )


def test_grader_crash_is_a_failed_attempt_not_a_crash(tmp_path):
    def broken_grade(ctx):
        raise RuntimeError("boom")

    task = dict(
        taskmod.TASKS[0],
        grade=broken_grade,
        budget={"max_turns": 4, "max_tool_calls": 10, "max_seconds": 60},
    )
    report = run_all([task], solution_worker, out_dir=tmp_path)

    assert report["exit_code"] == 1
    assert report["tasks"][0]["attempts"][0]["status"] == "failed"
    assert "grader crashed" in report["tasks"][0]["attempts"][0]["notes"][0]


def test_cli_budget_overrides_per_task_budget(tmp_path):
    # The csv task allows 25 tool calls; the global cap of 2 must still win.
    report = run_all(
        taskmod.TASKS,
        noisy_worker,
        out_dir=tmp_path,
        budget={"max_tool_calls": 2},
        task_ids=["csv_drop_invalid_rows"],
    )

    assert report["exit_code"] == 2
    assert report["task_budgets"]["csv_drop_invalid_rows"]["max_tool_calls"] == 2
    assert report["tasks"][0]["attempts"][0]["failure_class"] == "max_tool_calls"


def test_per_task_budgets_are_recorded(tmp_path):
    report = run_all(taskmod.TASKS, solution_worker, out_dir=tmp_path)

    assert report["task_budgets"]["csv_drop_invalid_rows"]["max_tool_calls"] == 25
    assert report["task_budgets"]["archive_with_exclusions"]["max_seconds"] == 180


def test_unknown_task_id_raises():
    with pytest.raises(ValueError):
        run_all(taskmod.TASKS, solution_worker, task_ids=["not-a-task"])


def test_no_ids_or_prompts_reused_from_other_suites():
    own = ROOT / "evals" / "novel_tasks"
    corpus = "\n".join(
        path.read_text(encoding="utf-8", errors="replace")
        for path in (ROOT / "evals").rglob("*")
        if path.is_file()
        and own not in path.parents
        and path.suffix in {".py", ".json", ".md"}
    )
    ids = [t["id"] for t in taskmod.TASKS]
    assert len(ids) == 6 and len(set(ids)) == 6
    prompts = [t["prompt"] for t in taskmod.TASKS]
    assert len(set(prompts)) == 6
    for task_id in ids:
        assert task_id not in corpus, task_id
    for prompt in prompts:
        assert prompt[:60] not in corpus, prompt[:60]


def test_cli_exit_codes(tmp_path):
    env = {"PYTHONPATH": str(ROOT), "PATH": "/usr/bin:/bin:/usr/local/bin"}

    ok = subprocess.run(
        cli(SCRIPT_PATH, tmp_path / "ok", "--tasks", "csv_drop_invalid_rows"),
        capture_output=True,
        text=True,
        env=env,
        cwd=ROOT,
        check=False,
    )
    assert ok.returncode == 0, ok.stderr
    assert (
        json.loads((tmp_path / "ok" / "report.json").read_text())["summary"]["passed"]
        == 1
    )

    tight_script = tmp_path / "tight.json"
    tight_script.write_text(
        json.dumps({"csv_drop_invalid_rows": [{"answer": "2", "tool_calls": 9}]}),
        encoding="utf-8",
    )
    tight = subprocess.run(
        cli(
            tight_script,
            tmp_path / "tight",
            "--tasks",
            "csv_drop_invalid_rows",
            "--max-tool-calls",
            "2",
        ),
        capture_output=True,
        text=True,
        env=env,
        cwd=ROOT,
        check=False,
    )
    assert tight.returncode == 2, tight.stderr
    assert "Traceback" not in tight.stderr and "Traceback" not in tight.stdout

    bad_script = tmp_path / "bad.json"
    bad_script.write_text(
        json.dumps({"csv_drop_invalid_rows": [{"error": "boom"}]}), encoding="utf-8"
    )
    bad = subprocess.run(
        cli(bad_script, tmp_path / "bad", "--tasks", "csv_drop_invalid_rows"),
        capture_output=True,
        text=True,
        env=env,
        cwd=ROOT,
        check=False,
    )
    assert bad.returncode == 1, bad.stderr
