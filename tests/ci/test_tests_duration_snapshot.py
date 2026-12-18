"""The six Python slices partition on ONE duration snapshot per run.

``--slice`` now splits on the measured per-file walls in ``test_durations.json``
(``HERMES_TEST_DURATIONS_PINNED``), because the static weights file left the
slowest slice at 2384 s against 1439 s for the fastest — and the run's whole
wall time is its slowest slice. That only holds if every slice reads the same
file: the partitions are computed independently, so two jobs that restored
different cache generations would drop files from one slice and run them twice
in another. These tests pin the shape that makes it safe.
"""
from __future__ import annotations

from pathlib import Path

from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ROOT / ".github" / "workflows" / "tests.yml"
SNAPSHOT = "test-durations-snapshot"


def _doc() -> dict:
    return YAML(typ="base").load(WORKFLOW.read_text(encoding="utf-8"))


def _steps(job: dict) -> list[dict]:
    return job.get("steps") or []


def _uses(step: dict) -> str:
    return str(step.get("uses") or "")


def _run_tests_step(job: dict) -> dict:
    return next(s for s in _steps(job) if "HERMES_TEST_SLICE" in (s.get("env") or {}))


def test_one_job_publishes_the_snapshot_and_the_slices_wait_for_it() -> None:
    jobs = _doc()["jobs"]
    plan = jobs["durations-plan"]
    assert [s.get("name") for s in _steps(plan) if (s.get("with") or {}).get("name") == SNAPSHOT], (
        "durations-plan must upload the snapshot artifact"
    )
    assert not any(_uses(s).startswith("actions/checkout@") for s in _steps(plan)), (
        "no checkout: the cache restore creates the file, and a checkout is what the "
        "clean-worktree step guards"
    )
    assert jobs["test"]["needs"] == "durations-plan", "the slices must not start before it"


def test_every_slice_downloads_that_one_snapshot_instead_of_restoring_a_cache() -> None:
    job = _doc()["jobs"]["test"]
    downloads = [s for s in _steps(job) if _uses(s).startswith("actions/download-artifact@")]
    assert len(downloads) == 1, [s.get("name") for s in _steps(job)]
    assert (downloads[0].get("with") or {}).get("name") == SNAPSHOT
    assert not any("actions/cache" in _uses(s) and "save" not in _uses(s) for s in _steps(job)), (
        "a per-job cache restore is exactly the second generation the pin rules out"
    )
    assert any("actions/cache/save@" in _uses(s) for s in _steps(job)), (
        "main must still save the durations it measured, or the snapshot never improves"
    )


def test_the_pin_is_set_only_on_the_sliced_python_run() -> None:
    jobs = _doc()["jobs"]
    pinned = [s for s in _steps(jobs["test"]) if (s.get("env") or {}).get("HERMES_TEST_DURATIONS_PINNED") == "1"]
    assert pinned == [_run_tests_step(jobs["test"])], (
        "the flag belongs on the step that slices; e2e still partitions on the weights"
    )
    for name, job in jobs.items():
        if name == "test":
            continue
        assert not any("HERMES_TEST_DURATIONS_PINNED" in (s.get("env") or {}) for s in _steps(job)), name


def test_the_download_fails_loudly_rather_than_falling_back_per_slice() -> None:
    job = _doc()["jobs"]["test"]
    download = next(s for s in _steps(job) if _uses(s).startswith("actions/download-artifact@"))
    assert download.get("continue-on-error") in (None, False), (
        "a slice that silently partitions on different input is a coverage hole"
    )


def test_the_runner_forwards_the_pin_through_its_hermetic_environment() -> None:
    """run_tests.sh runs the suite under `env -i` with an explicit allowlist.

    A knob missing from that list is a silent no-op: the slices would partition on
    the static weights and nothing in the log would say so.
    """
    script = (ROOT / "scripts" / "run_tests.sh").read_text(encoding="utf-8")
    allowlist = script.split("for _test_var in", 1)[1].split("; do", 1)[0]
    assert "HERMES_TEST_DURATIONS_PINNED" in allowlist
