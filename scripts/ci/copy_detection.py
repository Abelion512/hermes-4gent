#!/usr/bin/env python3
"""Find an upstream commit's content wearing one of our accounts' names, without fetching blobs.

An account-holder may commit upstream's work with no trailer at all, and then no claim exists to
check. The only way to see it is to compare the content, and a fork's job cannot download upstream's
blobs to do it. The patch is enough: GitHub returns a commit's per-file diff in ``files[].patch``,
and the lines a commit adds are the part that identifies it.

So a commit is a candidate copy when the lines it adds to a file, whitespace-normalized and
whitespace-only lines dropped, mostly appear in the lines an upstream commit adds to the same file.
"Mostly" is ``COPY_THRESHOLD`` of the commit's own added lines, over at least ``MIN_ADDED_LINES`` of
them, so a one-line change that happens to match does not count.

Candidates are narrowed before anything is compared, because upstream has thousands of commits: only
commits touching the same files, inside ``WINDOW_DAYS``, and never more than the caps below. A commit
with no candidate is not proof that no copy exists upstream; it means none was looked at. The caller
turns a skipped check into a notice, never into a silent pass.
"""

from __future__ import annotations

import hashlib
import re
import subprocess
import sys
import urllib.error
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from github_api import api_fetch
from datetime import datetime, timedelta, timezone

COPY_THRESHOLD = 0.8
MIN_ADDED_LINES = 5
WINDOW_DAYS = 90
MAX_FILES = 5
MAX_CANDIDATES = 10
# A commit that touches more files than this is compared on the first ones only: a merge from
# upstream can carry tens of thousands of files, and comparing every one of them is what took the
# job to a rate limit. The cap is a notice, never a silent pass.
MAX_COMPARED_FILES = 200
GIT_TIMEOUT = 120
ADDED = re.compile(r"^\+(?!\+\+)")


def added_lines(patch: str) -> list[str]:
    """The lines a patch adds, whitespace-normalized, with whitespace-only lines dropped."""
    lines = []
    for line in (patch or "").splitlines():
        if not ADDED.match(line):
            continue
        text = " ".join(line[1:].split())
        if text:
            lines.append(text)
    return lines


def fingerprint(lines: list[str]) -> str:
    return hashlib.sha256("\n".join(lines).encode("utf-8")).hexdigest()


def similarity(ours: list[str], theirs: list[str]) -> float:
    """How much of our added content the other commit also adds: 0.0 to 1.0, our lines as the base."""
    if not ours:
        return 0.0
    remaining = list(theirs)
    shared = 0
    for line in ours:
        if line in remaining:
            remaining.remove(line)
            shared += 1
    return shared / len(ours)


def files_of(commit: dict) -> dict[str, str]:
    """The patches a commit's API object carries, by filename."""
    return {entry["filename"]: entry.get("patch") or "" for entry in commit.get("files") or []}


def blobs_of(commit: dict) -> dict[str, str]:
    """The blob SHA of each file a commit changed, by filename: the API already reports it."""
    return {entry["filename"]: str(entry.get("sha") or "") for entry in commit.get("files") or []}


def _git(*args: str, cwd: str | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(("git", *args), cwd=cwd, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", stdin=subprocess.DEVNULL, timeout=GIT_TIMEOUT, check=False)


class LocalUpstream:
    """Upstream's blob SHAs, read from the clone the caller has already fetched.

    One API call per file per candidate is what exhausted this job's quota: a merge commit carrying
    23,816 files turned the copy check into thousands of requests. The clone ``upstream_identity``
    fetches for the containment test already holds upstream's trees (``--filter=blob:none`` keeps the
    trees and skips the file contents), so a file's blob SHA is a local lookup.
    """

    def __init__(self, workdir: Path, runner=_git):
        self.workdir = Path(workdir)
        self.runner = runner
        self.trees: dict[str, dict[str, str]] = {}

    def tree(self, ref: str) -> dict[str, str]:
        """Every path's blob SHA at one ref, read once and kept."""
        if ref in self.trees:
            return self.trees[ref]
        tree: dict[str, str] = {}
        listing = self.runner("ls-tree", "-r", ref, cwd=str(self.workdir))
        if listing.returncode == 0:
            for line in listing.stdout.splitlines():
                meta, _, name = line.partition("\t")
                fields = meta.split()
                if len(fields) == 3 and fields[1] == "blob":
                    tree[name] = fields[2]
        self.trees[ref] = tree
        return tree

    def blob(self, name: str, ref: str) -> str:
        """One file's blob SHA at one ref, or "" when the clone does not have it."""
        return self.tree(ref).get(name, "")


UPSTREAM_REF = "main"


class Finder:
    """Candidate selection and comparison for one pull request's commits, through the API."""

    def __init__(self, fetch, upstream: str, repo: str, window_days: int = WINDOW_DAYS,
                 max_files: int = MAX_FILES, max_candidates: int = MAX_CANDIDATES,
                 threshold: float = COPY_THRESHOLD, minimum: int = MIN_ADDED_LINES,
                 max_compared: int = MAX_COMPARED_FILES, workdir: Path | None = None):
        self.fetch = fetch
        self.upstream = upstream
        self.repo = repo
        self.window_days = window_days
        self.max_files = max_files
        self.max_candidates = max_candidates
        self.threshold = threshold
        self.minimum = minimum
        self.max_compared = max_compared
        # Upstream's own copies come from the clone the caller already fetched when it has one; the
        # API is the fallback for an offline or clone-less run.
        self.local = LocalUpstream(workdir) if workdir is not None else None
        self.notes: list[str] = []

    def _get(self, path: str) -> dict | None:
        try:
            return self.fetch(path)
        except (urllib.error.URLError, urllib.error.HTTPError, ValueError, OSError) as failure:
            self.notes.append(f"the copy check could not read {path}: {failure}")
            return None

    def candidates(self, filenames: list[str], since: str) -> list[str]:
        """Upstream commits that touch these files inside the window, capped, newest first."""
        found: list[str] = []
        for filename in filenames[: self.max_files]:
            query = urllib.parse.urlencode({"path": filename, "since": since, "per_page": 20})
            listing = self._get(f"/repos/{self.upstream}/commits?{query}")
            if listing is None:
                continue
            for commit in listing if isinstance(listing, list) else []:
                sha = commit.get("sha", "")
                if sha and sha not in found:
                    found.append(sha)
            if len(found) >= self.max_candidates:
                break
        return found[: self.max_candidates]

    def check_commit(self, sha: str, committed_at: str) -> dict | None:
        """The upstream commit this pull request commit copies, read from this repository's API."""
        detail = self._get(f"/repos/{self.repo}/commits/{sha}")
        if not isinstance(detail, dict):
            return None
        return self.check(sha, files_of(detail), committed_at, blobs_of(detail))

    def _blob(self, repo: str, name: str, ref: str) -> str:
        """The git blob SHA of one file at one commit, or "" when it cannot be read.

        A response without the file's own path is not that file: the fake and the API both answer
        other shapes on the same fetch, and a guess here would excuse a real copy.
        """
        query = urllib.parse.urlencode({"ref": ref})
        found = self._get(f"/repos/{repo}/contents/{name}?{query}")
        if not isinstance(found, dict) or found.get("path") != name:
            return ""
        return str(found.get("sha") or "")

    def _upstream_blob(self, name: str, ref: str) -> str:
        """Upstream's blob SHA for one file: the local clone when there is one, the API otherwise."""
        if self.local is not None:
            return self.local.blob(name, ref)
        return self._blob(self.upstream, name, ref)

    def _restores_upstream(self, name: str, sha: str, upstream_sha: str, ours_blob: str = "") -> bool:
        """True when this commit's file is byte-identical to upstream's own copy of that file.

        Restoring a file upstream owns is a legitimate provenance action, and the added lines alone
        cannot tell it from a copy. The blob SHA can: the matched commit is upstream's version, and
        so is upstream's current ref, because a restore usually puts back the newest upstream file
        rather than the one whose patch it most resembles.

        Our own side comes from the commit object's ``files[].sha``, which is the same blob SHA the
        contents endpoint answers: reading it costs no call at all.
        """
        ours = ours_blob or self._blob(self.repo, name, sha)
        if not ours:
            return False
        return any(ours == self._upstream_blob(name, ref) for ref in (upstream_sha, UPSTREAM_REF))

    def check(self, sha: str, files: dict[str, str], committed_at: str,
              blobs: dict[str, str] | None = None) -> dict | None:
        """The upstream commit this one copies, or None when nothing compared matches."""
        ours = {name: added_lines(patch) for name, patch in files.items()}
        ours = {name: lines for name, lines in ours.items() if len(lines) >= self.minimum}
        if not ours:
            return None
        if len(ours) > self.max_compared:
            self.notes.append(f"{sha[:12]} touches {len(ours)} files; the copy check compares the first "
                              f"{self.max_compared}")
            ours = dict(list(ours.items())[: self.max_compared])
        since = _window_start(committed_at, self.window_days)
        best: dict | None = None
        for candidate in self.candidates(list(ours), since):
            if candidate == sha:
                continue
            detail = self._get(f"/repos/{self.upstream}/commits/{candidate}")
            if not isinstance(detail, dict):
                continue
            theirs = files_of(detail)
            for name, lines in ours.items():
                if name not in theirs:
                    continue
                score = similarity(lines, added_lines(theirs[name]))
                if score >= self.threshold and self._restores_upstream(name, sha, candidate,
                                                                       (blobs or {}).get(name, "")):
                    # Upstream owns this file and this commit put upstream's own copy back: the
                    # lines are identical because the file is identical, not because it was lifted.
                    self.notes.append(f"{sha[:12]} restores upstream's own {name} from {candidate[:12]}")
                    continue
                if score >= self.threshold and (best is None or score > best["score"]):
                    best = {"copy_of": candidate, "file": name, "score": round(score, 2),
                            "author": (detail.get("commit", {}).get("author") or {}).get("name", ""),
                            "date": (detail.get("commit", {}).get("author") or {}).get("date", "")}
        return best


def _window_start(committed_at: str, days: int) -> str:
    """The earliest candidate date, ISO 8601, from the commit's own timestamp or from today."""
    try:
        moment = datetime.fromisoformat(committed_at or "")
    except ValueError:
        moment = datetime.now(timezone.utc)  # noqa: UP017 - 3.10 in the local venv
    return (moment - timedelta(days=days)).strftime("%Y-%m-%dT%H:%M:%SZ")
