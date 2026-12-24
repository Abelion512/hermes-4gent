"""nix.yml runs on the paths the ``nix`` lane selects, and on nothing else.

The workflow used to answer that question with its own ``Detect affected
areas`` job — a second run of the same classifier, in a second workflow, for
one boolean. The paths filter replaces it, which makes the list in
``nix.yml`` the lane definition as far as CI is concerned: if it drifts from
``_NIX_LANE_PATHS``, a PR that changes the flake stops running the flake
check and nothing says so.
"""

import importlib.util
from pathlib import Path

from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[2]

_spec = importlib.util.spec_from_file_location(
    "classify_changes", ROOT / "scripts" / "ci" / "classify_changes.py"
)
if _spec is None or _spec.loader is None:
    raise ImportError("Failed to load classify_changes.py")
classify_changes = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(classify_changes)


def _workflow(name):
    return YAML(typ="base").load((ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8"))


def _classifier_paths():
    """The lane's paths as the filter spells them: a directory gets ``**``."""
    return {
        f"{path}**" if path.endswith("/") else path
        for path in classify_changes._NIX_LANE_PATHS
    }


def test_the_pull_request_filter_is_the_nix_lane():
    paths = _workflow("nix.yml")["on"]["pull_request"]["paths"]
    assert set(paths) == _classifier_paths()


def _matches(path, changed):
    """GitHub paths-filter matching: ``dir/**`` is a prefix, a bare path is exact."""
    return changed.startswith(path[:-2]) if path.endswith("/**") else changed == path


def test_the_filter_selects_every_path_the_lane_selects():
    """Spot-check the classifier itself, so a constant that changed meaning fails here."""
    paths = set(_workflow("nix.yml")["on"]["pull_request"]["paths"])
    for changed in ("nix/checks.nix", "flake.nix", "flake.lock", "uv.lock",
                    "pyproject.toml", "pnpm-lock.yaml", "package.json"):
        assert classify_changes.classify([changed])["nix"] is True, changed
        assert any(_matches(path, changed) for path in paths), changed
    for changed in ("hermes_agent/cli.py", "README.md", "apps/desktop/package.json"):
        assert classify_changes.classify([changed])["nix"] is False, changed
        assert not any(_matches(path, changed) for path in paths), changed


def test_a_push_to_main_and_a_release_call_are_not_filtered():
    """A merge must build the flake whatever it touched, and a stable release forces it."""
    triggers = _workflow("nix.yml")["on"]
    assert triggers["push"] == {"branches": ["main"]}
    assert "workflow_call" in triggers


def test_the_duplicate_classifier_job_is_gone():
    jobs = _workflow("nix.yml")["jobs"]
    assert "detect" not in jobs
    for job in jobs.values():
        assert "detect" not in (job.get("needs") or [])
