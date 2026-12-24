"""Tripwire for fork-owned files.

A reconcile that resolves by taking upstream's tree deletes fork files without
leaving a deletion commit, so the loss is invisible in `git log -- <path>`.
Every path here was dropped that way at least once. If one disappears again,
this test fails instead of the file quietly going missing.
"""
import json
import pathlib

import pytest

ROOT = pathlib.Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "scripts" / "ci" / "fork_owned_paths.json"


def _paths():
    return json.loads(MANIFEST.read_text())["paths"]


def test_manifest_is_not_empty():
    assert _paths(), "scripts/ci/fork_owned_paths.json must list at least one fork-owned path"


@pytest.mark.parametrize("path", _paths())
def test_fork_owned_path_exists(path):
    assert (ROOT / path).exists(), (
        f"fork-owned file {path} vanished from the tree. A tree swap to upstream dropped it; "
        "restore it instead of deleting the entry in scripts/ci/fork_owned_paths.json."
    )
