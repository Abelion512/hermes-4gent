"""The content tier of the author-preserved guard: a copy is caught by what it contains.

``scripts/ci/upstream_patch_index.py`` indexes upstream's commits by patch id and by a fingerprint
of the lines each one adds. These tests build a throwaway repository so every case is real git, not
a stub: an exact copy, a nudged copy whose patch id no longer matches, a commit upstream does not
have, and the index cache.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

ROOT = Path(__file__).resolve().parents[2]
if str(ROOT) not in sys.path:
    sys.path.insert(0, str(ROOT))

from scripts.ci import upstream_patch_index as index_module


def git(repo: Path, *args: str) -> str:
    done = subprocess.run(("git", *args), cwd=repo, capture_output=True, text=True, check=True)
    return done.stdout.strip()


def commit(repo: Path, name: str, body: str, author: str = "Upstream Person <up@example.com>") -> str:
    path = repo / "work.txt"
    path.write_text(body, encoding="utf-8")
    git(repo, "add", "work.txt")
    git(repo, "-c", "user.name=" + author.split(" <")[0], "-c", f"user.email={author.split('<')[1][:-1]}",
        "commit", "-q", "-m", f"change {name}")
    return git(repo, "rev-parse", "HEAD")


@pytest.fixture()
def repo(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Path:
    """A repository with an ``upstream`` branch holding two commits, and a clean checkout of it."""
    origin = tmp_path / "origin"
    origin.mkdir()
    git(origin, "init", "-q", "-b", "main")
    git(origin, "config", "user.name", "Upstream Person")
    git(origin, "config", "user.email", "up@example.com")
    (origin / "work.txt").write_text("one\n", encoding="utf-8")
    git(origin, "add", "work.txt")
    git(origin, "commit", "-q", "-m", "first")
    commit(origin, "two", "one\ntwo\n")
    commit(origin, "three", "one\ntwo\nthree\n")

    clone = tmp_path / "clone"
    git(tmp_path, "clone", "-q", str(origin), str(clone))
    git(clone, "config", "user.name", "Fork Person")
    git(clone, "config", "user.email", "fork@example.com")
    monkeypatch.chdir(clone)
    return clone


def test_an_exact_copy_is_matched_by_patch_id(repo: Path) -> None:
    """A commit that re-applies upstream's change under another author is caught, exactly."""
    upstream_head = git(repo, "rev-parse", "origin/main")
    target = git(repo, "rev-parse", "origin/main~1")
    git(repo, "checkout", "-q", "-B", "copy", f"{target}^")
    git(repo, "cherry-pick", "-n", target)
    git(repo, "commit", "-q", "--author", "Fork Person <fork@example.com>", "-m", "copied work")
    copy = git(repo, "rev-parse", "HEAD")

    index = index_module.build(upstream_head, depth=50)

    assert index_module.lookup(index, copy) == (target, "patch_id")


def test_a_nudged_copy_is_matched_by_its_added_lines(repo: Path) -> None:
    """The same added lines at a different position change the patch id, not the fingerprint."""
    upstream_head = git(repo, "rev-parse", "origin/main")
    index = index_module.build(upstream_head, depth=50)
    target = git(repo, "rev-parse", "origin/main~1")
    upstream_author = git(repo, "show", "-s", "--format=%aN <%aE>", target)

    # The same added line, but against different context: an unrelated line lands first, so the
    # copy's diff adds only "two" after "an unrelated line" where upstream added it after "one".
    git(repo, "checkout", "-q", "-B", "nudged", f"{target}^")
    (repo / "work.txt").write_text("one\nan unrelated line\n", encoding="utf-8")
    git(repo, "add", "work.txt")
    git(repo, "commit", "-q", "-m", "unrelated line first")
    (repo / "work.txt").write_text("one\nan unrelated line\ntwo\n", encoding="utf-8")
    git(repo, "add", "work.txt")
    git(repo, "commit", "-q", "--author", "Fork Person <fork@example.com>", "-m", "nudged copy")
    nudged = git(repo, "rev-parse", "HEAD")

    patch_id, _signature = index_module.fingerprints(nudged)

    assert patch_id not in index["patch_ids"], "the nudged copy must not share the patch id"
    assert index_module.lookup(index, nudged) == (target, "line_sig")
    assert upstream_author == "Upstream Person <up@example.com>"


def test_our_own_commit_matches_nothing(repo: Path) -> None:
    """A commit upstream does not have is not a finding: no match says nothing."""
    upstream_head = git(repo, "rev-parse", "origin/main")
    index = index_module.build(upstream_head, depth=50)
    git(repo, "checkout", "-q", "-B", "ours", "origin/main")
    ours = commit(repo, "ours", "one\ntwo\nthree\nfour\n", author="Fork Person <fork@example.com>")

    assert index_module.lookup(index, ours) is None


def test_the_index_is_cached_for_the_head_it_was_built_for(repo: Path, tmp_path: Path,
                                                          monkeypatch: pytest.MonkeyPatch) -> None:
    """A second run for the same head reads the cache instead of walking upstream again."""
    upstream_head = git(repo, "rev-parse", "origin/main")
    cache = tmp_path / "cache"
    monkeypatch.setenv(index_module.CACHE_ENV, str(cache))

    first = index_module.load_or_build(upstream_head, depth=50)
    written = cache / f"upstream-patch-index-{upstream_head}.json"

    assert written.is_file()
    assert json.loads(written.read_text(encoding="utf-8"))["upstream_head"] == upstream_head
    assert index_module.load_or_build(upstream_head, depth=50) == first


def test_the_fingerprint_ignores_the_order_of_the_added_lines() -> None:
    """A hunk that moved keeps its lines, so it keeps its signature; a changed line does not."""
    assert index_module.line_signature(b"+one\n+two\n") == index_module.line_signature(b"+two\n+one\n")
    assert index_module.line_signature(b"+one\n+two\n") != index_module.line_signature(b"+one\n+three\n")


def test_an_empty_index_matches_nothing() -> None:
    """A checkout that could not fetch upstream judges no content, rather than failing a PR."""
    assert index_module.lookup({}, "0" * 40) is None


def test_the_cache_directory_is_optional() -> None:
    """With no cache directory set, the module still answers (it just does not cache)."""
    previous = os.environ.pop(index_module.CACHE_ENV, None)
    try:
        assert index_module.cache_dir() is None
    finally:
        if previous is not None:
            os.environ[index_module.CACHE_ENV] = previous


def test_a_git_that_runs_out_of_time_returns_no_index(repo: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """A slow runner must not fail the PR it could not read: the walk times out, the index is empty.

    The content tier treats an empty index as "could not judge", so the caller records a notice
    instead of crashing. Before this, `subprocess.run` raised `TimeoutExpired` straight through
    `build()` and took the whole guard down (repo-guards run 156832513727)."""
    commit(repo, "upstream.txt", "one\n")

    real_run = subprocess.run

    def timed_out(args, *rest, **kwargs):
        if tuple(args)[:2] == ("git", "log"):
            raise subprocess.TimeoutExpired(cmd="git log", timeout=index_module.GIT_TIMEOUT)
        return real_run(args, *rest, **kwargs)

    monkeypatch.setattr(index_module.subprocess, "run", timed_out)
    assert index_module.build("HEAD") == {}
    assert index_module.load_or_build("HEAD") == {}


def test_a_failed_patch_id_pass_returns_no_index(repo: Path, monkeypatch: pytest.MonkeyPatch) -> None:
    """Half an index is worse than none: an empty patch-id tier would be cached and never retried."""
    commit(repo, "upstream.txt", "one\n")
    real_run = subprocess.run

    def patch_id_fails(args, *rest, **kwargs):
        if tuple(args)[:2] == ("git", "patch-id"):
            raise subprocess.TimeoutExpired(cmd="git patch-id", timeout=index_module.GIT_TIMEOUT)
        return real_run(args, *rest, **kwargs)

    monkeypatch.setattr(index_module.subprocess, "run", patch_id_fails)
    assert index_module.build("HEAD") == {}
