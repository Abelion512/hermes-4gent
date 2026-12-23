"""scripts/ci/copy_detection.py: upstream's content under an account's name, found without blobs.

The fixture is the real commit the fork got wrong: NousResearch/hermes-agent `9b79bda4bd`, by
Cestercian, whose two files were re-committed here under one of the four accounts with no trailer.
"""

from __future__ import annotations

import json
import sys
import urllib.error
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts" / "ci"
FIXTURE = Path(__file__).resolve().parent / "fixtures" / "upstream-cestercian-9b79bda4bd.json"
sys.path.insert(0, str(SCRIPTS))

from copy_detection import Finder, added_lines, files_of, fingerprint, similarity


def upstream_commit() -> dict:
    return json.loads(FIXTURE.read_text(encoding="utf-8"))


class Api:
    """The two endpoints the finder reads, answered from one fixture."""

    def __init__(self, listing: list[str], detail: dict | None, failure: Exception | None = None):
        self.listing = listing
        self.detail = detail
        self.failure = failure
        self.paths: list[str] = []

    def __call__(self, path: str):
        self.paths.append(path)
        if self.failure is not None:
            raise self.failure
        if path.startswith("/repos/NousResearch/hermes-agent/commits?"):
            return [{"sha": sha} for sha in self.listing]
        return self.detail


def finder(api: Api, **kwargs) -> Finder:
    return Finder(api, "NousResearch/hermes-agent", "Abelion512/hermes-4gent", **kwargs)


def test_a_real_copy_is_detected():
    """The account-holder committed upstream's patch; the lines are the same, so it is a copy."""
    commit = upstream_commit()
    api = Api([commit["sha"]], commit)
    copy = finder(api).check_commit("1" * 40, commit["date"])
    assert copy is not None, api.paths
    assert copy["copy_of"] == commit["sha"]
    assert copy["score"] == 1.0
    assert copy["file"] in files_of(commit)


def test_his_own_work_with_similar_but_different_content_passes():
    """Half the added lines are the same; the other half is his, and that is not a copy."""
    commit = upstream_commit()
    mine = json.loads(json.dumps(commit))
    for entry in mine["files"]:
        lines = added_lines(entry["patch"])
        kept, replaced = lines[: len(lines) // 2], lines[len(lines) // 2:]
        entry["patch"] = "@@ -1,1 +1,1 @@\n" + "".join(f"+{line}\n" for line in kept) + "".join(
            f"+    own_{i} = {i}\n" for i in range(len(replaced)))
    api = Api([commit["sha"]], commit)
    ours = Finder(api, "NousResearch/hermes-agent", "Abelion512/hermes-4gent")
    assert ours.check("2" * 40, files_of(mine), mine["date"]) is None
    for entry in mine["files"]:
        name = entry["filename"]
        assert similarity(added_lines(files_of(mine)[name]), added_lines(files_of(commit)[name])) < 0.8


def test_no_candidate_is_not_a_verdict():
    """Nothing to compare against is a pass, and it says so by staying quiet, not by failing."""
    commit = upstream_commit()
    api = Api([], None)
    ours = finder(api)
    assert ours.check_commit("3" * 40, commit["date"]) is None
    assert ours.notes == []


def test_an_api_failure_is_a_notice_not_a_silent_pass():
    """A rate limit must not read as 'no copy': it is reported, and the caller can say so."""
    commit = upstream_commit()
    api = Api([], None, failure=urllib.error.HTTPError("url", 403, "rate limit", None, None))
    ours = finder(api)
    assert ours.check_commit("4" * 40, commit["date"]) is None
    assert ours.notes and "could not read" in ours.notes[0]


class Contents:
    """The commits fixture plus the contents endpoint, so a restore can be told from a copy."""

    def __init__(self, commit: dict, fork_blob: str, upstream_blob: str, upstream_main_blob: str | None = None):
        self.commit = commit
        self.fork_blob = fork_blob
        self.upstream_blob = upstream_blob
        self.upstream_main_blob = upstream_blob if upstream_main_blob is None else upstream_main_blob

    def __call__(self, path: str):
        if path.startswith("/repos/NousResearch/hermes-agent/commits?"):
            return [{"sha": self.commit["sha"]}]
        if "/contents/" in path:
            name = path.split("/contents/", 1)[1].split("?", 1)[0]
            if path.startswith("/repos/NousResearch/hermes-agent/"):
                blob = self.upstream_main_blob if "ref=main" in path else self.upstream_blob
            else:
                blob = self.fork_blob
            return {"path": name, "sha": blob, "type": "file"}
        return self.commit


def test_a_file_restored_from_upstream_is_not_a_copy():
    """The commit put upstream's own file back: identical content, so the provenance action stands."""
    commit = upstream_commit()
    api = Contents(commit, fork_blob="a" * 40, upstream_blob="a" * 40)
    ours = Finder(api, "NousResearch/hermes-agent", "Abelion512/hermes-4gent")
    assert ours.check_commit("7" * 40, commit["date"]) is None
    assert any("restores upstream's own" in note for note in ours.notes)


def test_a_copy_into_a_different_file_is_still_caught():
    """Upstream's lines, this repository's own file: different content, so it is a copy."""
    commit = upstream_commit()
    api = Contents(commit, fork_blob="b" * 40, upstream_blob="c" * 40)
    ours = Finder(api, "NousResearch/hermes-agent", "Abelion512/hermes-4gent")
    copy = ours.check_commit("8" * 40, commit["date"])
    assert copy is not None
    assert copy["copy_of"] == commit["sha"]


def test_an_unreadable_file_is_not_a_restoration():
    """No blob to compare means the copy stands: the exemption must never be the safe default."""
    commit = upstream_commit()
    api = Contents(commit, fork_blob="", upstream_blob="")
    ours = Finder(api, "NousResearch/hermes-agent", "Abelion512/hermes-4gent")
    assert ours.check_commit("9" * 40, commit["date"]) is not None


def test_a_file_restored_from_upstreams_current_ref_is_not_a_copy():
    """The restore put back upstream's newest file, not the commit whose patch it resembles."""
    commit = upstream_commit()
    api = Contents(commit, fork_blob="d" * 40, upstream_blob="e" * 40, upstream_main_blob="d" * 40)
    ours = Finder(api, "NousResearch/hermes-agent", "Abelion512/hermes-4gent")
    assert ours.check_commit("a" * 40, commit["date"]) is None
    assert any("restores upstream's own" in note for note in ours.notes)


def test_a_tiny_change_is_never_judged():
    """Under the minimum added lines there is nothing to compare, so nothing is accused."""
    api = Api(["5" * 40], {"sha": "5" * 40, "commit": {"author": {}}, "files": [
        {"filename": "a.py", "patch": "@@ -1 +1 @@\n+x = 1\n"}]})
    ours = finder(api)
    assert ours.check("6" * 40, {"a.py": "@@ -1 +1 @@\n+x = 1\n"}, "2026-12-21T00:00:00Z") is None


def test_the_fingerprint_ignores_whitespace_and_blank_lines():
    one = added_lines("@@ -1 +1 @@\n+  a  =  1\n+\n+   \n+b = 2\n")
    other = added_lines("@@ -9 +9 @@\n+a = 1\n+b = 2\n")
    assert one == other
    assert fingerprint(one) == fingerprint(other)


@pytest.mark.parametrize("ours,theirs,expected", [
    (["a", "b"], ["a", "b"], 1.0),
    (["a", "b"], ["a"], 0.5),
    (["a", "b"], [], 0.0),
    ([], ["a"], 0.0),
])
def test_similarity_counts_our_lines(ours, theirs, expected):
    assert similarity(ours, theirs) == expected
