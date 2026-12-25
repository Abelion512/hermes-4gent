"""Tripwires for the fork's patch layer.

``main`` here is upstream plus a patch layer: the files listed in
``scripts/ci/patch_layer_baseline.json`` are the ones whose content differs from
the recorded upstream commit. A reconcile that resolves by taking upstream's
tree loses them without leaving a deletion commit, so neither ``git log -- <path>``
nor a deletion review shows the loss.

Two ways to lose a patch-layer file, and one test for each:

* it disappears from the tree, or
* it stays, but its content becomes exactly upstream's again.

The second is the case ``scripts/ci/copy_detection.py`` cannot see: it compares a
commit's added lines against upstream's, and a restore-to-upstream commit adds
nothing of ours to compare. It is also the case
``scripts/ci/fork_owned_paths.json`` cannot see, because that manifest only asks
whether a path exists.

A return to upstream content is sometimes intended. Record it in the baseline's
``allowed_returns`` with the reason, and the test stops reporting it. The entry is
the only way to say so on purpose: deleting a path from the baseline makes the
next regenerate put it back, and leaves nothing to review.
"""

from __future__ import annotations

import hashlib
import json
import pathlib

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
BASELINE = ROOT / "scripts" / "ci" / "patch_layer_baseline.json"


def _baseline() -> dict:
    return json.loads(BASELINE.read_text(encoding="utf-8"))


def _paths() -> dict[str, str | None]:
    return _baseline()["paths"]


def _allowed_returns() -> dict[str, str]:
    return _baseline().get("allowed_returns") or {}


def _git_blob_sha(path: pathlib.Path) -> str:
    """The blob SHA git would give this file's bytes: what the baseline recorded for upstream."""
    data = path.read_bytes()
    # Git object names are SHA-1 by definition; this is an identity check, not a security digest.
    return hashlib.sha1(b"blob %d\x00" % len(data) + data, usedforsecurity=False).hexdigest()


def test_baseline_is_wellformed():
    baseline = _baseline()
    assert baseline["upstream_base"], "patch_layer_baseline.json must record the upstream commit it measures against"
    assert len(baseline["upstream_base"]) == 40, "upstream_base must be a full commit SHA"
    paths = _paths()
    assert paths, "scripts/ci/patch_layer_baseline.json must list the patch layer"
    for path, blob in paths.items():
        assert not path.startswith("/") and ".." not in path.split("/"), f"{path}: path must be repo-relative"
        assert blob is None or len(blob) == 40, f"{path}: upstream blob must be a full SHA or null"


def test_allowed_returns_are_recorded_and_justified():
    paths = _paths()
    for path, reason in _allowed_returns().items():
        assert path in paths, (
            f"{path} is listed in allowed_returns but is not in the baseline; a path that is not "
            "part of the patch layer has nothing to return to upstream"
        )
        assert reason.strip(), f"{path} is allowed to return to upstream content without a recorded reason"


@pytest.mark.parametrize("path", sorted(_paths()))
def test_patch_layer_file_exists(path: str):
    assert (ROOT / path).is_file(), (
        f"patch-layer file {path} vanished from the tree. A tree swap to upstream dropped it; "
        "restore the file, do not delete the entry from scripts/ci/patch_layer_baseline.json."
    )


@pytest.mark.parametrize(
    "path",
    sorted(path for path, blob in _paths().items() if blob),
)
def test_patch_layer_file_is_not_upstream_content(path: str):
    upstream_blob = _paths()[path]
    if path in _allowed_returns():
        pytest.skip(f"return to upstream content recorded: {_allowed_returns()[path]}")
    if not (ROOT / path).is_file():
        pytest.skip("file is missing; test_patch_layer_file_exists reports it")
    assert _git_blob_sha(ROOT / path) != upstream_blob, (
        f"patch-layer file {path} is byte-identical to upstream again. Either the fork's change was "
        "lost in a reconcile, or the return was intended: if it was intended, record it in "
        "scripts/ci/patch_layer_baseline.json under allowed_returns with the reason."
    )
