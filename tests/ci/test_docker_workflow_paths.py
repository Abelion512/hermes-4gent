"""docker.yml starts on the paths the ``docker`` lane selects, and on nothing else.

The workflow used to start for every pull request and answer the question in its
own first job: a runner allocated, the classifier run, and a build job that was
then skipped. The paths filter asks the same question before a runner is
allocated, which makes the list in ``docker.yml`` the lane definition as far as
CI is concerned: if it drifts from ``_DOCKER_PATHS``, a PR that changes the image
stops running the image checks and nothing says so.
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
        for path in classify_changes._DOCKER_PATHS
    }


def test_the_pull_request_filter_is_the_docker_lane():
    paths = _workflow("docker.yml")["on"]["pull_request"]["paths"]
    assert set(paths) == _classifier_paths()


def _matches(path, changed):
    """GitHub paths-filter matching: ``dir/**`` is a prefix, a bare path is exact."""
    return changed.startswith(path[:-2]) if path.endswith("/**") else changed == path


def test_directory_lane_entries_end_with_a_slash():
    for path in classify_changes._DOCKER_PATHS:
        if (ROOT / path).is_dir():
            assert path.endswith("/"), path


def test_the_filter_selects_every_path_the_lane_selects():
    """Spot-check the classifier itself, so a constant that changed meaning fails here."""
    paths = set(_workflow("docker.yml")["on"]["pull_request"]["paths"])
    for changed in ("Dockerfile", "docker/entrypoint.sh", ".hadolint.yaml", "uv.lock",
                    "pm/install.mjs", "tests/docker/test_image.py", "scripts/build/webapp.mjs"):
        assert classify_changes.classify([changed])["docker"] is True, changed
        assert any(_matches(path, changed) for path in paths), changed
    for changed in ("hermes_agent/cli.py", "README.md", "apps/desktop/src/app/main.tsx"):
        assert classify_changes.classify([changed])["docker"] is False, changed
        assert not any(_matches(path, changed) for path in paths), changed


def test_the_filter_matches_github_glob_semantics():
    """A bare filename is exact, and a directory only matches below itself."""
    paths = set(_workflow("docker.yml")["on"]["pull_request"]["paths"])
    assert not any(_matches(path, "Dockerfile.prod") for path in paths)
    assert any(_matches(path, "pm/install.mjs") for path in paths)
    assert any(_matches(path, "scripts/build/a/b.py") for path in paths)


def test_a_push_to_main_and_a_release_call_are_not_filtered():
    """A merge must build the image whatever it touched, and a release forces it."""
    triggers = _workflow("docker.yml")["on"]
    assert triggers["push"] == {"branches": ["main"]}
    assert "workflow_call" in triggers
