"""Upstream commits this fork merged must stay ancestors of HEAD.

A reconcile that resolves by taking upstream's tree deletes the fork's files and the commits that
carry them, without leaving a deletion commit; `git log -- <path>` then says nothing and the loss is
silent (see docs/engineering/LESSONS.md). This test reads the recorded upstream SHAs from
scripts/ci/upstream_main_anchors.json and fails when one is no longer an ancestor of HEAD.
"""

from __future__ import annotations

import json
import subprocess
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
MANIFEST = ROOT / "scripts" / "ci" / "upstream_main_anchors.json"

FETCH_TIMEOUT = 300


def _git(*args: str, timeout: int = 60) -> subprocess.CompletedProcess[str]:
    return subprocess.run(
        ["git", *args],
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        stdin=subprocess.DEVNULL,
        timeout=timeout,
        check=False,
    )


def _anchors() -> list[dict[str, str]]:
    return json.loads(MANIFEST.read_text(encoding="utf-8"))["anchors"]


def test_manifest_names_well_formed_anchors() -> None:
    anchors = _anchors()
    assert anchors, "scripts/ci/upstream_main_anchors.json must record at least one upstream commit"
    for anchor in anchors:
        assert len(anchor["sha"]) == 40, anchor
        assert all(c in "0123456789abcdef" for c in anchor["sha"]), anchor
        assert anchor["source"].strip(), anchor


@pytest.fixture(scope="module")
def full_history() -> None:
    """Give the ancestry question a commit graph to answer it in.

    CI checks out shallow. Ancestry needs the graph, not the files, so one blobless unshallow is
    enough; when that is not possible (no network, or not a git checkout at all) the test says so
    instead of pretending the history is complete.
    """
    if _git("rev-parse", "--git-dir").returncode != 0:
        pytest.skip("not a git checkout; the ancestry guard needs one")
    shallow = _git("rev-parse", "--is-shallow-repository").stdout.strip()
    if shallow != "true":
        return
    got = _git(
        "fetch", "--unshallow", "--filter=blob:none", "--no-tags", "origin", timeout=FETCH_TIMEOUT
    )
    if got.returncode != 0:
        _last_line = (got.stderr.strip().splitlines() or ["no output"])[-1][:200]
        pytest.skip(
            f"shallow checkout and deepening failed ({_last_line}); the ancestry guard cannot read "
            "history here"
        )


@pytest.mark.parametrize("anchor", _anchors(), ids=lambda a: a["sha"][:10])
def test_upstream_anchor_is_still_an_ancestor(anchor: dict[str, str], full_history: None) -> None:
    sha = anchor["sha"]
    if _git("cat-file", "-e", f"{sha}^{{commit}}").returncode != 0:
        pytest.fail(
            f"upstream commit {sha[:10]} ({anchor['source']}) is not in this clone at all. History "
            "that carried it was rewritten or the fork was re-created; fetch upstream and merge, "
            "never set the tree."
        )
    if _git("merge-base", "--is-ancestor", sha, "HEAD").returncode != 0:
        pytest.fail(
            f"upstream commit {sha[:10]} ({anchor['source']}, recorded {anchor['recorded_at']}) is no "
            "longer an ancestor of HEAD. Something rewrote or replaced main's history instead of "
            "merging upstream into it. Reconcile by fetching upstream and merging it, so the "
            "upstream SHAs stay in the graph."
        )
