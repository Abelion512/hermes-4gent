#!/usr/bin/env python3
"""Fail when a commit since the merge base with origin/main has an unmapped author email.

Run by the ``Check for unmapped contributor emails`` step of
``.github/workflows/repo-guards.yml``. An email is mapped if it has a file in
``contributors/emails/`` (one file per email, conflict-free) or an entry in the frozen legacy
AUTHOR_MAP in ``scripts/releases/authors_legacy.py``. Maintainer, bot and both GitHub noreply
forms (``<id>+<login>@`` and bare ``<login>@``) are skipped -- the bare form only once the account
is verified to exist, since its local part is user-controlled. Writes the
``contributor-check`` review status (scripts/ci/review_status.py).

Exit codes: 0 = every email mapped (or no new commits), 1 = at least one unmapped email.
"""

from __future__ import annotations

import fnmatch
import json
import os
import re
import subprocess
import sys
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


def new_author_emails() -> list[str] | int:
    """Sorted unique author emails (``sort -u``) since the merge base with origin/main.

    Returns git's exit code instead when there is no merge base: the step's ``bash -e`` stopped
    there, before any review status.
    """
    merge_base = _git("merge-base", "origin/main", "HEAD")
    if merge_base.returncode:
        return merge_base.returncode
    log = _git("log", f"{merge_base.stdout.strip()}..HEAD", "--format=%ae", "--no-merges").stdout
    emails = sorted(set(log.splitlines()))
    return emails if "".join(emails) else []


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
    emails = new_author_emails()
    if isinstance(emails, int):
        return emails
    if not emails:
        print("No new commits to check.")
        publish([], ARTIFACT)
        return 0
    try:
        legacy_map = LEGACY_MAP.read_text(encoding="utf-8-sig", errors="replace")
    except OSError:
        legacy_map = ""
    missing = [(email, author_name(email)) for email in emails if not is_mapped(email, legacy_map)]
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
