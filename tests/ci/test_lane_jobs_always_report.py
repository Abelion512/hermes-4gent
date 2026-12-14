"""A lane that is not selected must still report its required check names.

The protect-main ruleset requires the *inner* job names of three reusable workflows:
``JS & TS checks / JS & TS checks (1/2)``, ``... (2/2)``, ``Catalog tests / Catalog tests`` and
``Docs Site / docs-site-checks``. Two ways of gating a lane make those names never appear:

* a caller skipped by ``if:`` never invokes the reusable workflow, so its jobs do not exist and
  the pull request waits on checks that will never be created (a test-only PR waited forever);
* a *job* skipped by ``if:`` inside the workflow is reported, but a skipped matrix job reports its
  name with the raw ``${{ matrix.shard }}`` expression still in it, which matches nothing the
  ruleset requires.

So the lane gate lives on the steps. Every required name is created, the job runs, and with its
lane unselected every step is gated off: the check finishes green having done no work. The flag is
still detect's, so a selected lane runs exactly what it ran before - nothing here loosens a lane
that has work to do.
"""
from __future__ import annotations

from pathlib import Path

import pytest
from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github/workflows"

#: caller job in ci.yaml -> (reusable workflow, inner job, detect output that selects it)
LANES = {
    "js-tests": ("js-tests.yml", "check", "frontend"),
    "catalog-tests": ("catalog-tests.yml", "catalog-tests", "catalog"),
    "docs-site": ("docs-site-checks.yml", "docs-site-checks", "site"),
}


def _load(name: str):
    return YAML(typ="base").load((WORKFLOWS / name).read_text(encoding="utf-8"))


@pytest.mark.parametrize("caller", sorted(LANES))
def test_the_caller_always_invokes_the_workflow(caller: str) -> None:
    """No `if:` on the caller: a skipped caller creates none of the required names."""
    workflow, _, output = LANES[caller]
    job = _load("ci.yaml")["jobs"][caller]
    assert "if" not in job, f"ci.yaml:{caller} must not gate the caller; pass `lane` instead"
    assert job["uses"].endswith(f".github/workflows/{workflow}")
    assert job["with"]["lane"] == f"${{{{ needs.detect.outputs.{output} == 'true' }}}}"


@pytest.mark.parametrize("caller", sorted(LANES))
def test_the_lane_gate_is_on_the_steps_and_not_on_the_job(caller: str) -> None:
    workflow, inner, _ = LANES[caller]
    doc = _load(workflow)
    job = doc["jobs"][inner]
    # A job-level `if:` would collapse the matrix name to its raw expression.
    assert "if" not in job, f"{workflow}:{inner} must not gate the job; gate its steps"
    for step in job["steps"]:
        assert "inputs.lane" in str(step.get("if", "")), (
            f"{workflow}:{inner} step {step.get('name') or step.get('uses')!r} is not lane-gated"
        )


@pytest.mark.parametrize("caller", sorted(LANES))
def test_the_lane_input_defaults_to_running_the_work(caller: str) -> None:
    """A caller that forgets the input keeps today's behaviour rather than silently skipping."""
    workflow, _, _ = LANES[caller]
    lane = _load(workflow)["on"]["workflow_call"]["inputs"]["lane"]
    assert lane["type"] == "boolean"
    # ruamel's base loader keeps scalars as strings.
    assert str(lane["default"]).lower() == "true"


def test_dependency_review_runs_on_every_pull_request() -> None:
    """A `paths:` trigger leaves its required check pending, not skipped: it never runs at all."""
    doc = _load("dependency-review.yml")
    assert "paths" not in doc["on"]["pull_request"]
    job = doc["jobs"]["dependency-review"]
    assert "if" not in job
    review = [s for s in job["steps"] if "dependency-review-action" in str(s.get("uses", ""))]
    assert review, "the review step is missing"
    for step in review:
        assert "steps.manifests.outputs.changed" in str(step.get("if", "")), (
            "the review must be gated on the manifest check, not on the trigger"
        )


def test_dependency_review_still_reviews_a_manifest_change() -> None:
    """The gate must be a real diff of the pull request's files, covering every manifest."""
    job = _load("dependency-review.yml")["jobs"]["dependency-review"]
    detect = next(s for s in job["steps"] if s.get("id") == "manifests")
    script = detect["run"]
    # The script matches with escaped dots; compare on the unescaped form.
    plain = script.replace("\\", "")
    for manifest in ("uv.lock", "pyproject.toml", "pnpm-lock.yaml", "package.json"):
        assert manifest in plain, f"{manifest} is not recognised as a dependency manifest"
    assert "changed=true" in script and "changed=false" in script
