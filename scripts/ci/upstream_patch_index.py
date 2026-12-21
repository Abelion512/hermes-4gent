#!/usr/bin/env python3
"""Content fingerprints of upstream's commits, so a copied commit is caught by what it contains.

Used by ``scripts/ci/check_commit_provenance.py``. A commit that copies upstream work can say
nothing about where it came from, and a trailer is only a claim: #466 carried upstream's patch
under its own author and credited nobody. This module answers one question from git alone — does
this commit's content already exist upstream? — in two tiers:

  - ``patch_id``: git's own stable patch id (``git patch-id --stable``). Exact copies, including
    ones whose commit message was rewritten.
  - ``line_sig``: sha256 over the commit's added lines, trailing whitespace stripped and the lines
    sorted. Catches a copy whose diff was nudged (a reformat, a moved hunk, hunks in another order)
    so its patch id no longer matches.

Nothing here reads a file through the GitHub API: the index is built by fetching upstream into the
local object store (``--depth`` bounded, ``--filter=blob:none``) and walking ``git log -p`` once.

The honest limit, which the PR body states too: a copy rewritten far enough that its added lines
change (renamed identifiers, reflowed code) matches neither tier and passes. So a match fails the
check, and no match says nothing.
"""

from __future__ import annotations

import hashlib
import json
import os
import subprocess
import sys
from pathlib import Path

# 2: the line fingerprint sorts the added lines, so a moved hunk keeps its signature.
INDEX_VERSION = 2
DEFAULT_DEPTH = 2000
GIT_TIMEOUT = 300
UPSTREAM_URL = os.environ.get("_HERMES_UPSTREAM_URL", "https://github.com/NousResearch/hermes-agent.git")
CACHE_ENV = "_HERMES_PATCH_INDEX_DIR"


def _git(*args: str, stdin: bytes | None = None) -> subprocess.CompletedProcess:
    return subprocess.run(("git", *args), capture_output=True, input=stdin,
                          timeout=GIT_TIMEOUT, check=False)


def _text(result: subprocess.CompletedProcess) -> str:
    return result.stdout.decode("utf-8", "replace")


def fetch_upstream(depth: int = DEFAULT_DEPTH, url: str = UPSTREAM_URL) -> str:
    """Fetch upstream's main into the local object store and return its head SHA, or "".

    ``--filter=blob:none`` keeps the transfer to commits and trees: the index needs diffs, and git
    fetches the blobs a diff touches on demand. A failed fetch is not a finding; the caller treats
    it as "this checkout cannot judge content".
    """
    fetched = _git("fetch", "--no-tags", "--quiet", f"--depth={depth}", "--filter=blob:none",
                   url, "main")
    if fetched.returncode != 0:
        return ""
    head = _git("rev-parse", "--verify", "--quiet", "FETCH_HEAD^{commit}")
    return _text(head).strip() if head.returncode == 0 else ""


def _records(log_output: bytes):
    """Split ``git log -p --format='commit %H'`` output into (sha, diff bytes) pairs."""
    sha = ""
    chunk: list[bytes] = []
    for line in log_output.splitlines(keepends=True):
        if line.startswith(b"commit ") and len(line.strip()) == 47:
            if sha:
                yield sha, b"".join(chunk)
            sha = line.strip().decode()[7:]
            chunk = []
        elif sha:
            chunk.append(line)
    if sha:
        yield sha, b"".join(chunk)


def line_signature(diff: bytes) -> str:
    """sha256 over the lines this commit adds, trailing whitespace stripped, sorted.

    Only ``+`` lines count, and a ``+++`` file header is not an added line. The lines are sorted
    before hashing, so the signature says nothing about where a hunk sits or in which order the
    hunks arrive: a moved or reordered hunk keeps the same lines, so it keeps the signature.
    Changing a line changes it.
    """
    added = []
    for line in diff.splitlines():
        if line.startswith(b"+") and not line.startswith(b"+++"):
            added.append(line[1:].rstrip())
    return hashlib.sha256(b"\n".join(sorted(added))).hexdigest() if added else ""


def build(rev: str, depth: int = DEFAULT_DEPTH) -> dict:
    """The index for *rev*: patch ids and line signatures of its last *depth* non-merge commits.

    An index that cannot be built is not a finding: a slow runner that runs out of
    ``GIT_TIMEOUT`` mid-walk, or a git that refuses the arguments, returns ``{}`` so the caller
    records that content could not be judged instead of failing the PR it could not read."""
    try:
        log = subprocess.run(
            ("git", "log", "-p", "--no-merges", "--format=commit %H", f"-n{int(depth)}", rev),
            capture_output=True, timeout=GIT_TIMEOUT, check=False,
        )
    except (subprocess.TimeoutExpired, OSError):
        return {}
    if log.returncode != 0:
        return {}
    patch_ids: dict[str, str] = {}
    line_sigs: dict[str, str] = {}
    for sha, diff in _records(log.stdout):
        sig = line_signature(diff)
        if sig:
            line_sigs.setdefault(sig, sha)
    # One `git patch-id` pass over the same log: it reads the commit ids out of the stream itself.
    try:
        ids = subprocess.run(("git", "patch-id", "--stable"), input=log.stdout,
                             capture_output=True, timeout=GIT_TIMEOUT, check=False)
    except (subprocess.TimeoutExpired, OSError):
        ids = None
    if ids is None or ids.returncode != 0:
        # Half an index is worse than none: it would be cached under this upstream head with an
        # empty patch-id tier, and every later run would load it and never compare patch ids again.
        return {}
    for row in _text(ids).splitlines():
        parts = row.split()
        if len(parts) == 2:
            patch_ids.setdefault(parts[0], parts[1])
    head = _git("rev-parse", "--verify", "--quiet", f"{rev}^{{commit}}")
    return {
        "version": INDEX_VERSION,
        "upstream_head": _text(head).strip(),
        "depth": int(depth),
        "patch_ids": patch_ids,
        "line_sigs": line_sigs,
    }


def cache_dir() -> Path | None:
    """Where the index is cached across runs, or None when the caller set no directory."""
    value = os.environ.get(CACHE_ENV, "").strip()
    return Path(value) if value else None


def load_or_build(rev: str, depth: int = DEFAULT_DEPTH) -> dict:
    """The index for *rev*, from the cache when the cached one is for the same head."""
    head = _text(_git("rev-parse", "--verify", "--quiet", f"{rev}^{{commit}}")).strip()
    directory = cache_dir()
    path = directory / f"upstream-patch-index-{head}.json" if directory and head else None
    if path is not None and path.is_file():
        try:
            cached = json.loads(path.read_text(encoding="utf-8-sig"))
        except (OSError, ValueError):
            cached = {}
        if cached.get("version") == INDEX_VERSION and cached.get("upstream_head") == head:
            return cached
    index = build(rev, depth)
    if path is not None and index:
        try:
            path.parent.mkdir(parents=True, exist_ok=True)
            path.write_text(json.dumps(index), encoding="utf-8")
        except OSError:
            pass  # a read-only cache directory costs speed, never correctness
    return index


def fingerprints(sha: str) -> tuple[str, str]:
    """(patch id, line signature) for one commit; ("", "") when git cannot produce them."""
    show = subprocess.run(("git", "show", "--no-merges", "--format=commit %H", sha),
                          capture_output=True, timeout=GIT_TIMEOUT, check=False)
    if show.returncode != 0:
        return "", ""
    sig = line_signature(show.stdout.split(b"\n", 1)[1] if b"\n" in show.stdout else b"")
    ids = subprocess.run(("git", "patch-id", "--stable"), input=show.stdout,
                         capture_output=True, timeout=GIT_TIMEOUT, check=False)
    patch_id = ""
    if ids.returncode == 0:
        parts = _text(ids).split()
        if parts:
            patch_id = parts[0]
    return patch_id, sig


def lookup(index: dict, sha: str) -> tuple[str, str] | None:
    """(upstream sha, tier) for a commit whose content upstream already has, else None.

    ``patch_id`` is tried first: an exact copy is the stronger statement, and its message names
    the tier so a reader knows how sure the match is.
    """
    if not index:
        return None
    patch_id, sig = fingerprints(sha)
    exact = index.get("patch_ids", {}).get(patch_id) if patch_id else None
    if exact and exact != sha:
        return exact, "patch_id"
    near = index.get("line_sigs", {}).get(sig) if sig else None
    if near and near != sha:
        return near, "line_sig"
    return None


if __name__ == "__main__":  # a local index build, for a human or a workflow warm-up step
    target = sys.argv[1] if len(sys.argv) > 1 else "FETCH_HEAD"
    built = load_or_build(target)
    print(f"upstream_head={built.get('upstream_head', '')} patch_ids={len(built.get('patch_ids', {}))} "
          f"line_sigs={len(built.get('line_sigs', {}))}")
