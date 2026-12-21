#!/usr/bin/env python3
"""Fail when a NEW commit since the merge base with origin/main has an unmapped author email.

Run by the ``Check for unmapped contributor emails`` step of
``.github/workflows/repo-guards.yml``. An email is mapped if it has a file in
``contributors/emails/`` (one file per email, conflict-free) or an entry in the frozen legacy
AUTHOR_MAP in ``scripts/releases/authors_legacy.py``. Maintainer, bot and both GitHub noreply
forms (``<id>+<login>@`` and bare ``<login>@``) are skipped -- the bare form only once the account
is verified to exist, since its local part is user-controlled.

A commit that is already in upstream ``main`` is skipped too, whatever its author: the fork keeps
that commit's SHA as it is, so it is never rewritten here and its author is upstream's contributor,
not a new one in this repository. The check is only about commits this fork introduced. Reachability
is read from an ``upstream/main`` (or ``origin/upstream-main``) ref when the checkout has one, and
otherwise from the upstream compare endpoint. An answer that could not be read is not a verdict:
the question is asked once more, and a second failure is printed as unverified instead of failing the
PR, because a network or rate-limit problem is not the PR's fault. Only "this commit is not in
upstream" fails. Writes the ``contributor-check`` review status (scripts/ci/review_status.py).

Exit codes: 0 = every email mapped (or no new commits), 1 = at least one unmapped email.
"""

from __future__ import annotations

import fnmatch
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from scripts.ci.review_status import action_required, publish

ARTIFACT = "contributor-check"
GIT_TIMEOUT = 120
LEGACY_MAP = Path("scripts/releases/authors_legacy.py")
SKIPPED = ("*teknium*", "*noreply@github.com*", "*dependabot*", "*github-actions*",
           "*anthropic.com*", "*cursor.com*")
# GitHub id+login noreply emails auto-resolve: GitHub assigns the id and login.
GITHUB_NOREPLY = re.compile(r"\+.*@users\.noreply\.github\.com")
# The bare form carries only a user-chosen local part, so it resolves only once the account is
# verified to exist (contributors/README.md documents both forms as auto-resolving).
BARE_NOREPLY = re.compile(
    r"^([A-Za-z0-9](?:[A-Za-z0-9]|-(?=[A-Za-z0-9])){0,38})@users\.noreply\.github\.com$"
)
LOGIN_PROBE_TIMEOUT = 10
RETRY_DELAY_SECONDS = 0.5
# The fork mirrors this repository: a commit of it is already in that history, SHA and all.
UPSTREAM_REPO = "NousResearch/hermes-agent"
UPSTREAM_REFS = ("upstream/main", "refs/remotes/upstream/main", "origin/upstream-main")
_login_exists_cache: dict[str, bool] = {}

HOW_TO_FIX = """\
Run from the PR branch:
```
python3 scripts/audit_pr_attribution.py --fix
git add contributors && git commit -m "chore: map contributor emails" && git push
```
Or map one email manually (do NOT edit AUTHOR_MAP in scripts/releases/authors_legacy.py):
```
python3 scripts/add_contributor.py <email> <github-username>
```
To find the GitHub username for an email:
```
gh api 'search/users?q=EMAIL+in:email' --jq '.items[0].login'
```
"""


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(("git", *args), stdout=subprocess.PIPE, text=True, encoding="utf-8",
                          errors="replace", stdin=subprocess.DEVNULL, timeout=GIT_TIMEOUT,
                          check=False)


def new_commits() -> list[tuple[str, str]] | int:
    """``(sha, author email)`` for every non-merge commit since the merge base with origin/main.

    Returns git's exit code instead when there is no merge base: the step's ``bash -e`` stopped
    there, before any review status.
    """
    merge_base = _git("merge-base", "origin/main", "HEAD")
    if merge_base.returncode:
        return merge_base.returncode
    log = _git("log", f"{merge_base.stdout.strip()}..HEAD", "--format=%H %ae", "--no-merges").stdout
    rows = [line.split(" ", 1) for line in log.splitlines() if line.strip()]
    return [(sha, email.strip()) for sha, email in rows if email.strip()]


def new_author_emails() -> list[str] | int:
    """Sorted unique author emails since the merge base with origin/main."""
    commits = new_commits()
    if isinstance(commits, int):
        return commits
    return sorted({email for _, email in commits})


def _upstream_ref() -> str | None:
    for ref in UPSTREAM_REFS:
        if _git("rev-parse", "--verify", "--quiet", ref).returncode == 0:
            return ref
    return None


def in_upstream_main(sha: str) -> bool | None:
    """True when ``sha`` is already in upstream main, False when it is not, None when unreadable.

    None is not a verdict: the caller asks once more before it treats the commit as unverified.

    A commit upstream already has keeps that SHA in the fork, so nothing here can rewrite it. The
    local ref answers without a network call; without one the compare endpoint does (``behind_by``
    counts the commits the base has that the head does not, so zero means "already in main").
    """
    ref = _upstream_ref()
    if ref:
        return _git("merge-base", "--is-ancestor", sha, ref).returncode == 0
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if not token:
        return None
    request = urllib.request.Request(
        f"https://api.github.com/repos/{UPSTREAM_REPO}/compare/{sha}...main",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                 "User-Agent": "hermes-contributor-guard"},
    )
    try:
        with urllib.request.urlopen(request, timeout=LOGIN_PROBE_TIMEOUT) as response:
            behind = json.load(response).get("behind_by")
    except (urllib.error.URLError, OSError, ValueError):
        return None
    return behind == 0 if isinstance(behind, int) else None


def upstream_status(sha: str) -> bool | None:
    """``in_upstream_main``, with one retry: an unreadable answer is asked again before it counts.

    The distinction matters. "This commit is not in upstream" is a finding about the PR; "I could not
    reach upstream" is a finding about the tool, and a network blip or a spent rate limit must not fail
    a PR. Two unreadable answers come back as None and the caller reports the commit as unverified.
    """
    for attempt in (1, 2):
        answer = in_upstream_main(sha)
        if answer is not None:
            return answer
        if attempt == 1:
            time.sleep(RETRY_DELAY_SECONDS)
    return None


def _login_exists(login: str) -> bool:
    """Whether GitHub confirms this account exists.

    Only probed with a token in the environment: an unauthenticated probe spends the shared
    60-requests-an-hour budget, and the guard runs on every PR. Any failure answers False, so an
    unverified local part never maps a commit.
    """
    if login in _login_exists_cache:
        return _login_exists_cache[login]
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN")
    if not token:
        return False
    request = urllib.request.Request(
        f"https://api.github.com/users/{login}",
        headers={"Authorization": f"Bearer {token}", "Accept": "application/vnd.github+json",
                 "User-Agent": "hermes-contributor-guard"},
    )
    try:
        with urllib.request.urlopen(request, timeout=LOGIN_PROBE_TIMEOUT) as response:
            found = json.load(response).get("login", "")
    except (urllib.error.URLError, OSError, ValueError):
        found = ""
    exists = found.casefold() == login.casefold()
    _login_exists_cache[login] = exists
    return exists


def is_mapped(email: str, legacy_map: str) -> bool:
    if any(fnmatch.fnmatchcase(email, pattern) for pattern in SKIPPED):
        return True
    if GITHUB_NOREPLY.search(email):
        return True
    bare = BARE_NOREPLY.match(email)
    if bare and _login_exists(bare.group(1)):
        return True
    # Case-insensitive: the directory cannot hold two case variants of one email.
    folded = email.casefold()
    emails_dir = Path("contributors/emails")
    if emails_dir.is_dir() and any(p.name.casefold() == folded and p.is_file() for p in emails_dir.iterdir()):
        return True
    return f'"{folded}"' in legacy_map.casefold()


def author_name(email: str) -> str:
    return _git("log", f"--author={email}", "--format=%an", "-1").stdout.strip()


def report(missing: list[tuple[str, str]]) -> None:
    print()
    print("⚠️  New contributor email(s) without a mapping:")
    print()
    for email, author in missing:
        print(f"  {email} ({author})")
    print()
    print("Add a mapping file (do NOT edit AUTHOR_MAP in scripts/releases/authors_legacy.py):")
    print("  python3 scripts/audit_pr_attribution.py --fix   # auto-resolve + create files")
    print("or manually:")
    for email, _ in missing:
        print(f"    python3 scripts/add_contributor.py {email} <github-username>")
    print()
    print("To find the GitHub username for an email:")
    print("  gh api 'search/users?q=EMAIL+in:email' --jq '.items[0].login'")


def main() -> int:
    commits = new_commits()
    if isinstance(commits, int):
        return commits
    if not commits:
        print("No new commits to check.")
        publish([], ARTIFACT)
        return 0
    try:
        legacy_map = LEGACY_MAP.read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        legacy_map = ""
    missing: list[tuple[str, str]] = []
    reported: set[str] = set()
    skipped_upstream = 0
    unverified = 0
    for sha, email in commits:
        if email.casefold() in reported or is_mapped(email, legacy_map):
            continue
        upstream = upstream_status(sha)
        if upstream is True:
            skipped_upstream += 1
            continue
        if upstream is None:
            unverified += 1
            print(f"⚠️  {email}: could not read whether {sha[:7]} is in upstream main "
                  "(network or rate limit), asked twice. Not failing the PR on an answer the tool "
                  "could not give.")
            continue
        reported.add(email.casefold())
        missing.append((email, author_name(email)))
    if skipped_upstream:
        print(f"ℹ️  {skipped_upstream} unmapped author(s) sit on commits already in upstream main: "
              "their SHA is kept as it is, so they are not new contributors here.")
    if unverified:
        print(f"ℹ️  {unverified} unmapped author(s) could not be checked against upstream main.")
    if not missing:
        print("✅ All contributor emails are mapped.")
        publish([], ARTIFACT)
        return 0
    report(missing)
    detail = "\n".join(f"{email} ({author})" for email, author in missing)
    publish(action_required("contributor attribution", "Unmapped contributor email(s)",
                            "New contributor email(s) are not in AUTHOR_MAP.", HOW_TO_FIX, detail),
            ARTIFACT, ascii_only=False)
    return 1


if __name__ == "__main__":
    sys.exit(main())
