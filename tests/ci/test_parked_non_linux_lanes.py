"""The macOS and Windows lanes stay parked for pull_request and push.

The owner's Linux-first decision (28 November 2026) parks the macOS and Windows
lanes on pull request and push, and keeps them defined so a reconcile with
upstream does not fight over them and a release still builds them. What stops a
lane is the job-level gate, so the gate is the load-bearing line: this test fails
if it disappears, if a new non-Linux lane arrives without it, or if a release
workflow picks one up by accident.
"""

from __future__ import annotations

import re
from pathlib import Path

import pytest

import hermes_yaml

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"

#: The gate every parked job carries. Both halves matter: the event name is what
#: parks a branch push and a pull request, and the tag test is what lets a release
#: tag through.
GATE_MARKERS = ("github.event_name", "github.ref_type == 'tag'")

#: Workflows that only a release, a dispatch or another workflow reaches. Their
#: macOS and Windows lanes are the deliverable, so they must stay ungated.
RELEASE_ONLY = {
    "bootstrap-installer-build.yml",
    "canary-e2e.yml",
    "desktop-bundle-smoke.yml",
    "desktop-bundled-release.yml",
    "desktop-release-linux.yml",
    "desktop-release-publish.yml",
    "desktop-release-win32-bundle.yml",
    "install-e2e.yml",
    "install-e2e-macos-bundled.yml",
    "install-e2e-macos-run.yml",
    "install-e2e-windows-bundled.yml",
    "install-e2e-windows-run.yml",
    "stable-release.yml",
}

#: Linux lanes that must keep starting on every event they already start on.
LINUX_LANES = ("tests.yml", "js-tests.yml", "lint.yml", "catalog-tests.yml", "docs-site-checks.yml")


def _load(name: str) -> dict:
    return hermes_yaml.safe_load((WORKFLOWS / name).read_text(encoding="utf-8-sig")) or {}


def _triggers(document: dict) -> set[str]:
    on = document.get("on") if "on" in document else document.get(True)
    if isinstance(on, str):
        return {on}
    if isinstance(on, list):
        return set(on)
    if isinstance(on, dict):
        return set(on)
    return set()


def _call_target(job: dict) -> str:
    uses = str((job or {}).get("uses") or "")
    if uses.startswith("./.github/workflows/"):
        return uses.rsplit("/", 1)[-1]
    return ""


def _reachable(roots: set[str]) -> set[str]:
    seen = set(roots)
    queue = list(roots)
    while queue:
        name = queue.pop(0)
        for job in (_load(name).get("jobs") or {}).values():
            target = _call_target(job or {})
            if target and target not in seen:
                seen.add(target)
                queue.append(target)
    return seen


def _in_scope() -> set[str]:
    """Workflows a pull request or a push can reach, directly or through ci.yaml."""
    automatic = {
        name
        for name in _workflow_names()
        if {"pull_request", "pull_request_target", "push"} & _triggers(_load(name))
    }
    return _reachable(automatic | {"ci.yaml"})


def _workflow_names() -> list[str]:
    return sorted(p.name for p in WORKFLOWS.glob("*.yml")) + sorted(p.name for p in WORKFLOWS.glob("*.yaml"))


def _non_linux_runners(job: dict, depth: int = 0) -> list[str]:
    """Runner labels that name macOS or Windows, read statically.

    Only ``runs-on`` and the matrix keys that choose a runner are read: a CodeQL
    target called ``rust-windows`` analyses Windows code on a Linux runner and is
    not a Windows lane.
    """
    found: list[str] = []
    target = _call_target(job)
    if target and depth < 4:
        # A job that calls a workflow carrying a macOS or Windows lane is itself a
        # non-Linux lane: gating the caller is what stops the callee.
        callee = _load(target) if target in _workflow_names() else {}
        callee_jobs = [j for j in (callee.get("jobs") or {}).values() if isinstance(j, dict)]
        if any(_non_linux_runners(j, depth + 1) and not _is_parked(j) for j in callee_jobs):
            found.append("uses:" + target)
    runs_on = job.get("runs-on")
    if isinstance(runs_on, str) and "${{" not in runs_on:
        if re.search(r"macos|windows", runs_on, re.IGNORECASE):
            found.append(runs_on)
    matrix = ((job.get("strategy") or {}).get("matrix") or {})
    if not isinstance(matrix, dict):
        # A matrix built by an expression names no runner statically.
        return found
    for key in ("runner", "os", "runs-on"):
        value = matrix.get(key)
        for label in value if isinstance(value, list) else [value]:
            if isinstance(label, str) and "${{" not in label and re.search(r"macos|windows", label, re.IGNORECASE):
                found.append(label)
    for entry in matrix.get("include") or []:
        if not isinstance(entry, dict):
            continue
        for key in ("runner", "os"):
            label = entry.get(key)
            if isinstance(label, str) and "${{" not in label and re.search(r"macos|windows", label, re.IGNORECASE):
                found.append(label)
    return found


def _is_parked(job: dict) -> bool:
    condition = str(job.get("if") or "")
    return all(marker in condition for marker in GATE_MARKERS)


def _parked_jobs() -> list[tuple[str, str, str]]:
    parked = []
    for name in _in_scope():
        for job_name, job in (_load(name).get("jobs") or {}).items():
            if not isinstance(job, dict):
                continue
            labels = _non_linux_runners(job)
            if labels and _is_parked(job):
                parked.append((name, job_name, labels[0]))
    return parked


def test_every_macos_or_windows_lane_reachable_from_a_pr_or_push_is_parked():
    ungated = []
    for name in _in_scope():
        if name in RELEASE_ONLY:
            continue
        for job_name, job in (_load(name).get("jobs") or {}).items():
            if not isinstance(job, dict):
                continue
            labels = _non_linux_runners(job)
            if labels and not _is_parked(job):
                ungated.append(f"{name}:{job_name} runs on {labels[0]}")
    assert not ungated, "macOS/Windows lanes start on pull_request or push again: " + "; ".join(ungated)


def test_the_gate_lets_a_release_tag_through():
    """A gate that dropped the tag test would park the release too."""
    gates = {
        str(job.get("if"))
        for name in _in_scope()
        for job in (_load(name).get("jobs") or {}).values()
        if isinstance(job, dict) and _is_parked(job)
    }
    assert gates, "no parked job found"
    for condition in gates:
        assert "github.ref_type == 'tag'" in condition, condition


def test_the_parked_lanes_are_the_ones_the_decision_names():
    parked = {(name, job) for name, job, _ in _parked_jobs()}
    assert {
        ("tests-os.yml", "os-tests"),  # the macOS and Windows unit legs
        ("tests-os.yml", "os-tests-win-arm64"),
        ("tests-os.yml", "e2e-windows"),
        ("bootstrap-installer.yml", "windows"),
        ("windows-install-update-e2e.yml", "install-update"),
        ("windows-venv-e2e.yml", "venv-holder-e2e"),
        ("windows-desktop-attach-e2e.yml", "attach"),
        ("windows-bundle-sdk.yml", "windows-bundle-tools"),
        ("sign-pm-inputs.yml", "sign"),
        ("desktop-deps-warm.yml", "warm"),
    } <= parked
    # The caller in tests-os.yml is gated too, so the callee's shards never start on a PR.
    assert _is_parked(_load("tests-os.yml")["jobs"]["install-update-e2e"])


def test_release_workflows_keep_their_macos_and_windows_lanes():
    """Parking must not reach the release: those lanes build the deliverable."""
    offenders = []
    for name in RELEASE_ONLY:
        for job_name, job in (_load(name).get("jobs") or {}).items():
            if isinstance(job, dict) and _non_linux_runners(job) and _is_parked(job):
                offenders.append(f"{name}:{job_name}")
    assert not offenders, "a release lane got parked: " + ", ".join(offenders)


def test_the_linux_lanes_are_untouched():
    offenders = []
    for name in LINUX_LANES:
        for job_name, job in (_load(name).get("jobs") or {}).items():
            if isinstance(job, dict) and _is_parked(job):
                offenders.append(f"{name}:{job_name}")
    assert not offenders, "a Linux lane got parked: " + ", ".join(offenders)


def test_pm_bundle_chooses_its_targets_per_event():
    """Its matrix mixes Linux and non-Linux runners, so the list itself is chosen."""
    document = _load("pm-bundle.yml")
    jobs = document["jobs"]
    assert "targets" in jobs, "pm-bundle lost the job that picks the targets"
    bundle = jobs["bundle"]
    assert bundle.get("needs") == "targets"
    assert "fromJSON(needs.targets.outputs.targets)" in str(bundle["strategy"]["matrix"]["target"])
    script = "".join(str(step.get("run") or "") for step in jobs["targets"]["steps"])
    assert "pull_request" in script and "ref_type" in script, script
    env = {}
    for step in jobs["targets"]["steps"]:
        env.update(step.get("env") or {})
    all_targets = str(env.get("ALL_TARGETS") or "")
    linux_only = str(env.get("LINUX_ONLY") or "")
    for label in ("darwin-arm64", "win32-x64", "win32-arm64"):
        assert label in all_targets, label
        assert label not in linux_only, label
    for label in ("linux-x64", "linux-arm64"):
        assert label in linux_only, label
