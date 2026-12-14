"""Linux-only guard for the CI lanes that still carry an OS matrix.

The fork runs Linux only, but the workflows keep upstream's macOS and Windows
entries: deleting them would turn every reconcile with upstream into a conflict.
What stops those legs is a job-level ``if:`` filter, so a skipped job takes no
runner and holds no queue slot.

That makes the gate the load-bearing line. This test fails if it disappears, and it
fails if a Windows or macOS job loses its stop condition, so a reconcile cannot
quietly start the non-Linux lanes again.

The gate is the ``non_linux_lanes`` input, not a ``matrix`` test: GitHub rejects
``matrix`` in a job-level ``if:`` ("Unrecognized named-value: 'matrix'", which failed
the whole ci.yaml run at startup), so the condition cannot name the matrix leg it is
skipping. No caller passes the input.
"""

from __future__ import annotations

from pathlib import Path

import pytest
from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"

NON_LINUX_MARKERS = ("macos", "windows")
#: The workflow_call input that gates every non-Linux leg. No caller sets it.
SWITCH = "non_linux_lanes"


def _ci_lane_files() -> list[str]:
    """The workflows the CI orchestrator runs: ci.yaml plus everything it calls.

    Release and desktop-artifact pipelines are deliberately out of scope. They build
    Windows and macOS deliverables that the release gate depends on, so they keep
    their runners.
    """
    yaml = YAML(typ="base")
    orchestrator = WORKFLOWS / "ci.yaml"
    data = yaml.load(orchestrator.read_text(encoding="utf-8")) or {}
    called = set()
    for job in (data.get("jobs") or {}).values():
        uses = str((job or {}).get("uses") or "")
        if uses.startswith("./.github/workflows/"):
            called.add(uses.rsplit("/", 1)[-1])
    return sorted({"ci.yaml", *called})


def _workflows() -> list[tuple[str, dict]]:
    yaml = YAML(typ="base")
    found = []
    for filename in _ci_lane_files():
        path = WORKFLOWS / filename
        data = yaml.load(path.read_text(encoding="utf-8")) or {}
        found.append((filename, data))
    return found


def _jobs() -> list[tuple[str, str, dict]]:
    out = []
    for filename, data in _workflows():
        for name, job in (data.get("jobs") or {}).items():
            out.append((filename, name, job or {}))
    return out


def _matrix_runner_labels(job: dict) -> list[str]:
    """Runner labels a matrix can produce: ``include[].runner``, ``include[].os`` and ``os``."""
    matrix = ((job.get("strategy") or {}).get("matrix")) or {}
    if not isinstance(matrix, dict):
        # A matrix built from a JSON expression has no labels to read here; the job
        # pins its runner elsewhere and the fixed-runner test covers it.
        return []
    labels: list[str] = []
    for entry in matrix.get("include") or []:
        if isinstance(entry, dict):
            for key in ("runner", "os", "runs-on"):
                if key in entry:
                    labels.append(str(entry[key]))
    for key in ("os", "runner"):
        values = matrix.get(key)
        if isinstance(values, list):
            labels.extend(str(value) for value in values)
        elif values is not None and not isinstance(values, dict):
            labels.append(str(values))
    return labels


def _runs_on(job: dict) -> str:
    runs_on = job.get("runs-on")
    if isinstance(runs_on, list):
        return " ".join(str(value) for value in runs_on)
    return str(runs_on or "")


def _condition(job: dict) -> str:
    return str(job.get("if") or "")


def _is_non_linux(text: str) -> bool:
    lowered = text.lower()
    return any(marker in lowered for marker in NON_LINUX_MARKERS)


def _os_matrix_jobs():
    for filename, name, job in _jobs():
        labels = _matrix_runner_labels(job)
        if any(_is_non_linux(label) for label in labels):
            yield filename, name, job, labels


def _fixed_non_linux_jobs():
    for filename, name, job in _jobs():
        if _matrix_runner_labels(job):
            continue
        if _is_non_linux(_runs_on(job)):
            yield filename, name, job


def test_every_os_matrix_job_is_gated_on_the_linux_only_switch():
    """A job whose matrix can produce a macOS or Windows runner must be gated off."""
    offenders = []
    for filename, name, job, labels in _os_matrix_jobs():
        condition = _condition(job).lower()
        if SWITCH not in condition:
            offenders.append(f"{filename}:{name} (matrix {labels}, if: {_condition(job) or '<none>'})")
        if "matrix" in condition:
            offenders.append(f"{filename}:{name} names `matrix` in a job-level if, which GitHub rejects")
    assert not offenders, (
        "these jobs keep a macOS/Windows matrix entry but no Linux-only gate, so the "
        "non-Linux legs would start: " + "; ".join(offenders)
    )


def test_the_linux_only_switch_defaults_to_off():
    """The gate is only real if it is off by default: no caller passes it."""
    yaml = YAML(typ="base")
    for filename, data in _workflows():
        call = (data.get("on") or data.get(True) or {}).get("workflow_call") or {}
        inputs = call.get("inputs") or {}
        if SWITCH not in inputs:
            continue
        spec = inputs[SWITCH] or {}
        # The base loader keeps scalars as strings.
        assert str(spec.get("type")) == "boolean", (filename, spec)
        assert str(spec.get("default")).lower() == "false", (filename, spec)
        return
    pytest.fail(f"no workflow declares the {SWITCH} input")


def test_every_fixed_non_linux_job_is_stopped():
    """A job pinned to a macOS or Windows runner must be stopped by its own condition."""
    offenders = []
    for filename, name, job in _fixed_non_linux_jobs():
        condition = _condition(job).lower()
        if "false" not in condition and SWITCH not in condition:
            offenders.append(f"{filename}:{name} (runs-on: {_runs_on(job)}, if: {_condition(job) or '<none>'})")
    assert not offenders, (
        "these jobs run on a macOS/Windows runner with no stop condition: " + "; ".join(offenders)
    )


def test_the_os_matrix_still_carries_upstreams_non_linux_entries():
    """The entries stay on purpose; this asserts the reconcile kept them, so the filter
    above keeps being exercised rather than silently matching nothing."""
    os_matrix = [
        (filename, name, labels)
        for filename, name, job, labels in _os_matrix_jobs()
    ]
    assert os_matrix, (
        "no workflow has a macOS/Windows matrix entry any more. Either upstream changed "
        "and this guard is now vacuous, or a reconcile dropped the entries the filter "
        "protects. Re-check tests-os.yml before deleting this test."
    )
    labels = [label.lower() for _f, _n, found in os_matrix for label in found]
    assert any("macos" in label for label in labels), labels
    assert any("windows" in label for label in labels), labels
