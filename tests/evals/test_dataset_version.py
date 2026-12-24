"""Tests for eval dataset versioning and criteria-drift detection.

Offline: manifests are YAML fixtures and report.py runs against tiny result
fixtures; no model or network. The report gate must print NOT COMPARABLE and
skip every average when the criteria hash differs, while old callers without
manifests still get a warning and a normal report.
"""

from __future__ import annotations

import json
import subprocess
import sys
from pathlib import Path

import hermes_yaml as yaml
import pytest

from evals._dataset_version import (
    DatasetVersionError,
    assert_comparable,
    criteria_hash,
    load_manifest,
    record_run,
)

REPO = Path(__file__).resolve().parents[2]
REPORT = REPO / "evals/readtool/report.py"


def _manifest(
    path: Path,
    *,
    dataset_id: str = "readtool",
    version: int = 1,
    text: str = "A task passes when its final response satisfies the task grader.",
    cases: int = 2,
) -> Path:
    data = {
        "schema_version": 1,
        "dataset_id": dataset_id,
        "version": version,
        "created_at": "2026-12-23",
        "commit": "abc123",
        "cases": cases,
        "criteria": {
            "id": "readtool-v1",
            "text": text,
            "hash": criteria_hash(text),
        },
    }
    path.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")
    return path


def _write_results(root: Path) -> Path:
    results = root / "results"
    for label, shift in (("baseline", 0.0), ("feat", 0.25)):
        model_dir = results / label / "model-a"
        model_dir.mkdir(parents=True)
        records = [
            {
                "task_id": "t1",
                "score": min(1.0, 1.0 + shift),
                "api_turns": 3,
                "tool_calls": 2,
                "read_file_calls": 1,
                "total_tokens": 1000,
                "wall_s": 5.0,
            },
            {
                "task_id": "t2",
                "score": max(0.0, 0.5 + shift),
                "api_turns": 4,
                "tool_calls": 3,
                "read_file_calls": 2,
                "total_tokens": 2000,
                "wall_s": 8.0,
            },
        ]
        (model_dir / "rep1.json").write_text(
            json.dumps({"records": records}), encoding="utf-8"
        )
    return results


def _report(results: Path, *args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        [
            sys.executable,
            str(REPORT),
            "--labels",
            "baseline",
            "feat",
            "--results",
            str(results),
            *args,
        ],
        capture_output=True,
        check=False,
        text=True,
    )


def test_load_manifest_and_missing_hash(tmp_path):
    manifest = _manifest(tmp_path / "dataset.yaml")
    loaded = load_manifest(manifest)
    assert loaded["dataset_id"] == "readtool"
    assert loaded["version"] == 1
    assert loaded["criteria"]["id"] == "readtool-v1"

    stale = _manifest(tmp_path / "no-hash.yaml")
    data = yaml.safe_load(stale.read_text(encoding="utf-8"))
    del data["criteria"]["hash"]
    stale.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")
    with pytest.raises(DatasetVersionError, match="criteria.hash is required"):
        load_manifest(stale)


def test_assert_comparable_rejects_criteria_hash_change(tmp_path):
    first = _manifest(tmp_path / "a.yaml", text="criteria A: one grading rule.")
    second = _manifest(
        tmp_path / "b.yaml", text="criteria B: a different grading rule."
    )
    with pytest.raises(DatasetVersionError, match="criteria hash differs"):
        assert_comparable(load_manifest(first), load_manifest(second))


def test_assert_comparable_rejects_dataset_id_change(tmp_path):
    first = _manifest(tmp_path / "a.yaml", dataset_id="readtool")
    second = _manifest(tmp_path / "b.yaml", dataset_id="other-tool")
    with pytest.raises(DatasetVersionError, match="dataset_id differs"):
        assert_comparable(load_manifest(first), load_manifest(second))


def test_assert_comparable_version_requires_explicit_bump(tmp_path):
    first = _manifest(tmp_path / "a.yaml", version=1, text="same criteria text")
    second = _manifest(tmp_path / "b.yaml", version=2, text="same criteria text")
    with pytest.raises(DatasetVersionError, match="version differs"):
        assert_comparable(load_manifest(first), load_manifest(second))
    assert_comparable(
        load_manifest(first), load_manifest(second), allow_version_bump=True
    )


def test_report_blocks_averages_on_criteria_change(tmp_path):
    results = _write_results(tmp_path)
    first = _manifest(
        tmp_path / "a.yaml", version=1, text="criteria A: one grading rule."
    )
    second = _manifest(
        tmp_path / "b.yaml", version=2, text="criteria B: a different grading rule."
    )
    completed = _report(results, "--dataset-a", str(first), "--dataset-b", str(second))
    assert completed.returncode == 2
    assert "NOT COMPARABLE" in completed.stdout
    assert "No averages or deltas" in completed.stdout
    assert "MEAN score" not in completed.stdout


def test_report_allows_version_bump_with_label(tmp_path):
    results = _write_results(tmp_path)
    first = _manifest(tmp_path / "a.yaml", version=1, text="same criteria text")
    second = _manifest(tmp_path / "b.yaml", version=2, text="same criteria text")
    completed = _report(results, "--dataset-a", str(first), "--dataset-b", str(second))
    assert completed.returncode == 0
    assert "version 1 -> 2" in completed.stdout
    assert "same criteria hash" in completed.stdout
    assert "MEAN score" in completed.stdout


def test_report_old_caller_falls_back_with_warning(tmp_path):
    results = _write_results(tmp_path)
    completed = _report(results)
    assert completed.returncode == 0
    assert "no dataset manifest found" in completed.stderr
    assert "MEAN score" in completed.stdout


def test_criteria_hash_ignores_key_order_and_whitespace_but_not_text(tmp_path):
    text = "line one\nline two\n"
    assert criteria_hash(text) == criteria_hash("line one line two")

    first = _manifest(tmp_path / "a.yaml", text=text)
    second = _manifest(tmp_path / "b.yaml", text=text)
    for path in (first, second):
        data = yaml.safe_load(path.read_text(encoding="utf-8"))
        reordered = {key: data[key] for key in reversed(list(data))}
        reordered["criteria"] = {
            key: data["criteria"][key] for key in reversed(list(data["criteria"]))
        }
        path.write_text(yaml.safe_dump(reordered, sort_keys=False), encoding="utf-8")

    assert (
        load_manifest(first)["criteria"]["hash"]
        == load_manifest(second)["criteria"]["hash"]
    )
    assert criteria_hash(text) != criteria_hash(text + " One more criterion.")


def test_stale_hash_is_rejected(tmp_path):
    manifest = _manifest(tmp_path / "stale.yaml")
    data = yaml.safe_load(manifest.read_text(encoding="utf-8"))
    data["criteria"]["text"] += " This line changes the criteria."
    manifest.write_text(yaml.safe_dump(data, sort_keys=False), encoding="utf-8")
    with pytest.raises(DatasetVersionError, match="criteria.hash does not match"):
        load_manifest(manifest)


def test_record_run_writes_dataset_identity(tmp_path):
    manifest = load_manifest(_manifest(tmp_path / "dataset.yaml"))
    target = tmp_path / "results" / "baseline" / "rep1.json"
    records = [{"task_id": "t1", "score": 1.0}]
    payload = record_run(records, manifest, target)
    saved = json.loads(target.read_text(encoding="utf-8"))
    assert payload == saved
    assert saved["dataset_id"] == "readtool"
    assert saved["version"] == 1
    assert saved["criteria_hash"] == manifest["criteria"]["hash"]
    assert saved["commit"] == "abc123"
    assert saved["records"] == records
