"""Mechanics for evals/task_spec: validation, phase split, reporting, exit codes.

Offline: a fake worker supplies answers, so these tests cover what the runner
does with data — and what it refuses to do — not prompt quality.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import pytest

from evals.task_spec.runner import Budget, run_spec
from evals.task_spec.spec import build_prompt, grade_task, load_spec, validate_spec

ROOT = Path(__file__).resolve().parents[2]
SPEC_PATH = ROOT / "evals" / "task_spec" / "example_spec.json"
ANSWERS_PATH = ROOT / "evals" / "task_spec" / "example_answers.json"


def base_spec():
    return load_spec(SPEC_PATH)


def answers():
    return json.loads(ANSWERS_PATH.read_text(encoding="utf-8"))


class RecordingWorker:
    def __init__(self, answers, turns=2, tool_calls=1):
        self.answers = dict(answers)
        self.turns = turns
        self.tool_calls = tool_calls
        self.calls = []

    def __call__(self, prompt, task, workspace):
        self.calls.append({"id": task["id"], "prompt": prompt})
        return {
            "answer": self.answers.get(task["id"], ""),
            "turns": self.turns,
            "tool_calls": self.tool_calls,
        }


def write_spec(tmp_path, spec, name="spec.json"):
    path = tmp_path / name
    path.write_text(json.dumps(spec), encoding="utf-8")
    return path


# ---------------------------------------------------------------------------
# validation
# ---------------------------------------------------------------------------


@pytest.mark.parametrize(
    "key",
    [
        "schema",
        "id",
        "tasks",
        "train_ids",
        "heldout_ids",
        "budget",
        "variants",
    ],
)
def test_missing_required_key_is_reported(tmp_path, key):
    spec = base_spec()
    spec.pop(key)
    problems = validate_spec(spec)
    assert problems, f"validation accepted a spec without {key!r}"
    assert any(key in problem for problem in problems), problems


def test_overlap_and_empty_heldout_rejected():
    overlap = base_spec()
    overlap["heldout_ids"] = ["heldout-a", "train-a"]
    assert any("overlap" in p for p in validate_spec(overlap))

    empty = base_spec()
    empty["heldout_ids"] = []
    assert any("heldout_ids" in p for p in validate_spec(empty))


def test_heldout_id_in_train_text_rejected():
    spec = base_spec()
    spec["tasks"].append(
        {
            "id": "train-c",
            "prompt": "Use heldout-a as the key.",
            "metric": "exact",
            "expected": "x",
        }
    )
    spec["train_ids"].append("train-c")
    assert any("held-out id 'heldout-a'" in p for p in validate_spec(spec))


def test_heldout_fixture_copy_rejected():
    spec = base_spec()
    spec["tasks"][2]["fixtures"]["notes.txt"] = "alpha\nbeta\ngamma\n"  # == train-a
    assert any("reuses fixture content" in p for p in validate_spec(spec))


def test_variant_cannot_contain_heldout_id():
    spec = base_spec()
    spec["variants"].append({"name": "cheat", "instruction": "see heldout-a"})
    assert any("held-out id" in p for p in validate_spec(spec))


def test_metric_and_budget_problems():
    spec = base_spec()
    spec["tasks"][0]["metric"] = "fuzzy"
    spec["tasks"][0].pop("expected")
    assert any("metric must be one of" in p for p in validate_spec(spec))

    no_expected = base_spec()
    no_expected["tasks"][0].pop("expected")
    assert any("needs a string 'expected'" in p for p in validate_spec(no_expected))

    rubric = base_spec()
    rubric["tasks"][0]["metric"] = "rubric"
    rubric["tasks"][0]["criteria"] = []
    assert any("needs a non-empty 'criteria'" in p for p in validate_spec(rubric))

    bad_budget = base_spec()
    bad_budget["budget"]["max_seconds"] = 0
    assert any("max_seconds" in p for p in validate_spec(bad_budget))

    missing_budget_key = base_spec()
    missing_budget_key["budget"].pop("max_turns")
    assert any(
        "budget" in p and "max_turns" in p for p in validate_spec(missing_budget_key)
    )


def test_structure_problems():
    unknown_key = base_spec()
    unknown_key["extra"] = 1
    assert any("unknown top-level key" in p for p in validate_spec(unknown_key))

    duplicate = base_spec()
    duplicate["tasks"].append(dict(duplicate["tasks"][0]))
    assert any("duplicate task id" in p for p in validate_spec(duplicate))

    unsplit = base_spec()
    unsplit["tasks"].append(
        {"id": "train-d", "prompt": "p", "metric": "exact", "expected": "1"}
    )
    assert any("not listed in any split" in p for p in validate_spec(unsplit))

    too_many_variants = base_spec()
    too_many_variants["max_variants"] = 1
    assert any("exceed max_variants" in p for p in validate_spec(too_many_variants))

    escaping_fixture = base_spec()
    escaping_fixture["tasks"][0]["fixtures"] = {"../evil.txt": "x"}
    assert any("escapes the workspace" in p for p in validate_spec(escaping_fixture))

    dup_variant = base_spec()
    dup_variant["variants"].append({"name": "baseline", "instruction": "x"})
    assert any("duplicate variant name" in p for p in validate_spec(dup_variant))


def test_schema_matches_validator_constants():
    from evals.task_spec import spec as specmod

    schema = json.loads(
        (ROOT / "evals" / "task_spec" / "schema.json").read_text(encoding="utf-8")
    )
    assert schema["required"] == [
        "schema",
        "id",
        "tasks",
        "train_ids",
        "heldout_ids",
        "budget",
        "variants",
    ]
    assert set(schema["$defs"]["task"]["properties"]) == specmod._TASK_KEYS
    assert set(schema["$defs"]["budget"]["properties"]) == specmod._BUDGET_KEYS
    assert set(schema["$defs"]["variant"]["properties"]) == specmod._VARIANT_KEYS
    assert schema["$defs"]["task"]["properties"]["metric"]["enum"] == list(
        specmod.METRICS
    )
    assert schema["$defs"]["task"]["required"] == ["id", "prompt", "metric"]


# ---------------------------------------------------------------------------
# metrics and prompt building
# ---------------------------------------------------------------------------


def test_build_prompt_and_grading():
    task = {"id": "t", "prompt": "Do the thing.", "metric": "exact", "expected": "42"}
    assert build_prompt({"name": "b", "instruction": ""}, task) == "Do the thing."
    assert (
        build_prompt({"name": "c", "instruction": "Be brief."}, task)
        == "Be brief.\n\nDo the thing."
    )
    assert grade_task(task, " 42\n") == (1.0, [])
    assert grade_task(task, "43")[0] == 0.0

    contains = {
        "id": "t2",
        "prompt": "p",
        "metric": "contains",
        "must_contain": ["a", "b"],
    }
    assert grade_task(contains, "xx a yy bb")[0] == 1.0
    assert grade_task(contains, "only a")[0] == 0.0

    rubric = {
        "id": "t3",
        "prompt": "p",
        "metric": "rubric",
        "criteria": [
            {"contains": "alpha", "weight": 1.0},
            {"contains": "beta", "weight": 1.0},
        ],
    }
    assert grade_task(rubric, "alpha here") == (0.5, ["missing 'beta'"])


# ---------------------------------------------------------------------------
# runner: phases, reporting, no selection
# ---------------------------------------------------------------------------


def test_report_has_both_phases_costs_and_no_selection(tmp_path):
    worker = RecordingWorker(answers())
    report, code = run_spec(SPEC_PATH, worker, out_path=tmp_path / "report.json")

    assert code == 0
    assert report["ok"] is True
    assert report["heldout_used_for_selection"] is False
    assert "none" in report["selection"]
    assert report["phases"] == {"train": "complete", "heldout": "complete"}
    assert report["summary"]["cells"] == 8  # 2 candidates x 2 train + 2 heldout
    assert report["summary"]["mean_heldout_score"] == 1.0
    assert "selected_variant" not in report and "best_variant" not in report

    for variant in report["variants"]:
        assert variant["train"]["mean_score"] == 1.0
        assert variant["heldout"]["mean_score"] == 1.0
        for split in ("train", "heldout"):
            cost = variant[split]["cost"]
            assert cost["turns"] > 0 and cost["tool_calls"] > 0 and cost["seconds"] >= 0
        assert set(variant["heldout"]["tasks"]) == {"heldout-a", "heldout-b"}

    written = json.loads((tmp_path / "report.json").read_text(encoding="utf-8"))
    assert written["summary"]["cells"] == 8


def test_train_phase_never_sees_heldout_data():
    worker = RecordingWorker(answers())
    run_spec(SPEC_PATH, worker, out_path=None)

    heldout_ids = {"heldout-a", "heldout-b"}
    assert len(worker.calls) == 8
    assert [c["id"] for c in worker.calls[:4]] == [
        "train-a",
        "train-b",
        "train-a",
        "train-b",
    ]
    assert not any(c["id"] in heldout_ids for c in worker.calls[:4])
    assert not any("heldout" in c["prompt"] for c in worker.calls[:4])
    assert sorted(c["id"] for c in worker.calls[4:]) == sorted(list(heldout_ids) * 2)


def test_score_drop_is_reported_not_silently_picked(tmp_path):
    class ConditionalWorker:
        def __call__(self, prompt, task, workspace):
            if "no other text" in prompt:  # the "brief" candidate
                return {"answer": "", "turns": 1, "tool_calls": 0}
            return {"answer": answers()[task["id"]], "turns": 1, "tool_calls": 0}

    report, code = run_spec(
        SPEC_PATH, ConditionalWorker(), out_path=tmp_path / "r.json"
    )
    assert code == 0
    by_name = {v["name"]: v for v in report["variants"]}
    assert by_name["baseline"]["heldout"]["mean_score"] == 1.0
    assert by_name["brief"]["heldout"]["mean_score"] == 0.0
    assert report["summary"]["mean_heldout_score"] == 0.5
    # Both candidates stay visible; nothing collapses to a winner.
    assert len(report["variants"]) == 2
    assert report["summary"]["budget_exhausted"] is False


def test_budget_exhaustion_is_exit_2_and_still_reports(tmp_path):
    spec = base_spec()
    spec["budget"]["max_turns"] = 1
    spec_path = write_spec(tmp_path, spec)
    worker = RecordingWorker(answers(), turns=5)

    report, code = run_spec(spec_path, worker, out_path=tmp_path / "r.json")
    assert code == 2
    assert report["ok"] is True
    assert report["summary"]["budget_exhausted"] is True
    assert all(
        c["status"] == "budget_exhausted"
        for v in report["variants"]
        for c in v["train"]["tasks"].values()
    )


def test_invalid_spec_never_runs(tmp_path):
    spec = base_spec()
    spec["heldout_ids"] = ["heldout-a", "train-a"]
    spec_path = write_spec(tmp_path, spec)
    worker = RecordingWorker(answers())

    report, code = run_spec(spec_path, worker, out_path=tmp_path / "r.json")
    assert code == 1
    assert report["ok"] is False
    assert report["errors"] and "overlap" in report["errors"][0]
    assert worker.calls == []  # validation stops before any execution
    assert (tmp_path / "r.json").exists()


def test_cli_exit_codes(tmp_path):
    env = {"PYTHONPATH": str(ROOT), "PATH": "/usr/bin:/bin:/usr/local/bin"}
    good = subprocess.run(
        [
            sys.executable,
            "-m",
            "evals.task_spec.runner",
            "--spec",
            str(SPEC_PATH),
            "--worker",
            "fake",
            "--answers",
            str(ANSWERS_PATH),
            "--out",
            str(tmp_path / "good.json"),
        ],
        capture_output=True,
        text=True,
        env=env,
        cwd=ROOT,
        check=False,
    )
    assert good.returncode == 0, good.stderr
    assert json.loads((tmp_path / "good.json").read_text())["ok"] is True

    bad_spec = write_spec(
        tmp_path, {**base_spec(), "heldout_ids": ["train-a"]}, "bad.json"
    )
    bad = subprocess.run(
        [
            sys.executable,
            "-m",
            "evals.task_spec.runner",
            "--spec",
            str(bad_spec),
            "--worker",
            "fake",
            "--answers",
            str(ANSWERS_PATH),
            "--out",
            str(tmp_path / "bad.json"),
        ],
        capture_output=True,
        text=True,
        env=env,
        cwd=ROOT,
        check=False,
    )
    assert bad.returncode == 1
    assert json.loads((tmp_path / "bad.json").read_text())["ok"] is False

    tight = subprocess.run(
        [
            sys.executable,
            "-m",
            "evals.task_spec.runner",
            "--spec",
            str(SPEC_PATH),
            "--worker",
            "fake",
            "--answers",
            str(ANSWERS_PATH),
            "--out",
            str(tmp_path / "tight.json"),
            "--max-turns",
            "1",
        ],
        capture_output=True,
        text=True,
        env=env,
        cwd=ROOT,
        check=False,
    )
    assert tight.returncode == 2, tight.stderr
    assert (
        json.loads((tmp_path / "tight.json").read_text())["summary"]["budget_exhausted"]
        is True
    )
