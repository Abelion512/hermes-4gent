#!/usr/bin/env python3
"""Fail when a PR that carries upstream work can only be merged by rewriting its SHAs.

AGENTS.md, "Fork sync: reconcile first": a commit taken from upstream keeps its author and its SHA,
and the way to bring one in is a PR from the contributor's fork merged with a merge commit. Squash
and rebase write a new SHA, and GitHub's compare counts commits by SHA: a rewritten upstream commit
stays "not in the fork" forever, so the fork looks behind by work it already has, and our own
changes stop counting when the PR is compared against its author's.

Two modes, because a merge method is not visible before the merge happens:

  PR (default, run on pull requests) - the commits of the PR are read, and a PR that carries
  upstream work fails when this repository's settings do not allow a merge commit at all: no button
  it has can land that PR without rewriting the SHA.

  ``--merged`` (run on pushes to the base branch) - every new commit whose subject ends ``(#N)`` is
  a squash merge of PR N; that PR's own commits are read, and the check fails when it carried
  upstream work. This is the check that compares the method actually used against the PR's type.

Writes the ``upstream-method`` review status (scripts/ci/review_status.py).

Exit codes: 0 = nothing to hold, or the merge method could not be read (reported as unverified,
never as a refusal); 1 = a squash that rewrites upstream work, or a PR this repo provably cannot
merge without one.
"""

from __future__ import annotations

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

from scripts.ci.check_commit_provenance import claims_of
from scripts.ci.review_status import action_required, publish

ARTIFACT = "upstream-method"
GIT_TIMEOUT = 120
API = "https://api.github.com"


def _api_base() -> str:
    """The API root, overridable so a test can answer from files instead of the network."""
    return os.environ.get("_HERMES_API_BASE") or API

# The accounts that author work here (AGENTS.md, "Commit identity"). Anyone else is upstream work
# arriving through a fork, and a squash would put our name on it.
OURS = {"abelion512", "belbelion", "abeliondev", "ch4oyue"}
OUR_EMAILS = {"agen.salva@gmail.com", "chrysler2530@gmail.com",
              "ihsanuddin20250200128@sibermu.ac.id", "ihsanuddin151@sma.belajar.id"}
SQUASH_SUBJECT = re.compile(r"\(#(?P<number>\d+)\)\s*$")
NOREPLY = re.compile(r"^\d+\+(?P<login>[^@+]+)@users\.noreply\.github\.com$", re.IGNORECASE)

HOW_TO_FIX = """\
Land this PR from the contributor's fork with a merge commit: the original commits keep their SHA
and their author, and the compare stops counting them as missing.

  gh pr merge <number> --merge        # not --squash, not --rebase

If this repository has merge commits turned off, turn them on for the duration of this merge, or ask
the owner to. A squash here writes a new SHA, and GitHub's compare counts SHAs, not content.
"""


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(("git", *args), capture_output=True, text=True, encoding="utf-8",
                          errors="replace", stdin=subprocess.DEVNULL, timeout=GIT_TIMEOUT, check=False)


def _api(path: str, token: str | None = None) -> object | None:
    """One API read; None when it did not answer, so a caller never reads silence as a yes.

    ``token`` defaults to the workflow token. ``token=""`` asks anonymously, which is how a public
    repository's settings are read when the token's own budget is spent.
    """
    if token is None:
        token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ""
    request = urllib.request.Request(f"{_api_base()}{path}", headers={
        "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
        **({"Authorization": f"Bearer {token}"} if token else {}),
    })
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return json.load(response)
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError):
        return None


def _pull_exists(repo: str, number: int) -> bool | None:
    """Whether ``number`` is a pull request in THIS repository; None when the API did not answer.

    A squash subject carries the number of the PR that was squashed, and a commit that came from
    upstream carries upstream's number. That PR does not exist here, which the API answers with 404.
    Reading that as "could not read" turned every pin merge red forever, so the two answers are kept
    apart: 404 is "not ours", silence is still "unverified".
    """
    token = os.environ.get("GITHUB_TOKEN") or os.environ.get("GH_TOKEN") or ""
    request = urllib.request.Request(f"{_api_base()}/repos/{repo}/pulls/{number}", headers={
        "Accept": "application/vnd.github+json", "X-GitHub-Api-Version": "2022-11-28",
        **({"Authorization": f"Bearer {token}"} if token else {}),
    })
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            return response.status == 200
    except urllib.error.HTTPError as error:
        return False if error.code == 404 else None
    except (urllib.error.URLError, TimeoutError):
        return None


def carries_upstream(commit: dict) -> bool:
    """A commit is upstream work when its author is not ours, or when its message says so."""
    author = commit.get("author") or {}
    email = str(((commit.get("commit") or {}).get("author") or {}).get("email") or "").lower()
    numbered = NOREPLY.match(email)
    login = str(author.get("login") or "").lower()
    if numbered:
        login = login or numbered.group("login").lower()
    if login and login not in OURS and email not in OUR_EMAILS:
        return True
    claims = claims_of(str((commit.get("commit") or {}).get("message") or ""))
    return bool(claims["original_author"] or claims["upstream_pr"] or claims["shas"])


def range_commits(base: str, head: str) -> list[dict]:
    """The non-merge commits a range adds, in the shape carries_upstream() reads."""
    out = _git("log", "--no-merges", "--format=%H%x1f%an%x1f%ae%x1f%B%x1e", f"{base}..{head}")
    commits = []
    for record in out.stdout.split("\x1e") if out.returncode == 0 else []:
        fields = record.strip("\n").split("\x1f", 3)
        if len(fields) != 4 or not fields[0].strip():
            continue
        sha, name, email, message = fields
        commits.append({"sha": sha.strip(), "author": {"login": name.strip()},
                        "commit": {"author": {"email": email.strip()}, "message": message}})
    return commits


def _merge_commit_setting(data: object) -> bool | None:
    """``allow_merge_commit`` from a repository read, or None when the answer did not carry it."""
    if not isinstance(data, dict) or not isinstance(data.get("allow_merge_commit"), bool):
        return None
    return data["allow_merge_commit"]


def merge_commits_allowed(repo: str) -> bool | None:
    """Whether this repository offers a merge commit at all; None when neither read answered.

    A token read can fail for reasons that say nothing about the repository - its hourly budget is
    spent, or the run holds a token the API will not take. A public repository answers the same
    question anonymously, so a failed token read is retried once without one before the guard
    calls the setting unreadable.
    """
    allowed = _merge_commit_setting(_api(f"/repos/{repo}"))
    if allowed is not None:
        return allowed
    return _merge_commit_setting(_api(f"/repos/{repo}", token=""))


def pull_commits(repo: str, number: int) -> list[dict] | None:
    data = _api(f"/repos/{repo}/pulls/{number}/commits?per_page=100")
    return data if isinstance(data, list) else None


def _fail(title: str, summary: str, detail: str) -> int:
    publish(action_required("upstream method", title, summary, HOW_TO_FIX, detail), ARTIFACT)
    print(f"::error::{summary}")
    for line in detail.splitlines():
        print(f"::error::{line}")
    print()
    print(HOW_TO_FIX)
    return 1


def check_merged(repo: str, base: str, head: str) -> int:
    """On a push: every squash merge of a PR that carried upstream work is a rewritten SHA."""
    found: list[str] = []
    for commit in range_commits(base, head):
        subject = next(iter(str(commit["commit"]["message"]).splitlines()), "")
        match = SQUASH_SUBJECT.search(subject)
        if not match:
            continue
        number = int(match.group("number"))
        commits = pull_commits(repo, number)
        if commits is None:
            if _pull_exists(repo, number) is False:
                print(f"::notice::#{number} is not a pull request in {repo}: the squash subject names "
                      "an upstream PR, so this push cannot be a squash of one of ours")
                continue
            return _fail("Squash merge could not be read",
                         f"PR #{number} was squashed, and its own commits could not be read.",
                         f"{commit['sha'][:10]} is the squash merge of #{number}.\n"
                         "Re-run the job; the check cannot pass without that PR's commits.")
        upstream = [c for c in commits if carries_upstream(c)]
        if upstream:
            found.append(f"{commit['sha'][:10]} squashes #{number}, which carried {len(upstream)} "
                         f"upstream commit(s): {', '.join(c['sha'][:10] for c in upstream[:5])}")
    if not found:
        print(f"::notice::No squash of an upstream-carrying PR between {base[:10]} and {head[:10]}")
        publish([], ARTIFACT)
        return 0
    return _fail("Upstream work was squashed", "A PR that carried upstream commits was squash-merged.",
                 "\n".join(found))


def check_pull_request(repo: str, base: str, head: str) -> int:
    """On a PR: refuse the case where no button this repository has can land it unrewritten."""
    commits = range_commits(base, head)
    upstream = [c for c in commits if carries_upstream(c)]
    if not upstream:
        print(f"::notice::No upstream commit in this PR ({len(commits)} commit(s) checked)")
        publish([], ARTIFACT)
        return 0
    allowed = merge_commits_allowed(repo)
    if allowed is None:
        # An unreadable setting is not evidence about this PR. The guard exists to stop a squash of
        # upstream work, and it cannot say that a squash is the only way in without the setting, so
        # it reports the gap and leaves the merge to the people who can check it.
        print("::warning::Merge settings could not be read, with the workflow token or anonymously; "
              "the merge method for this PR is unverified, not refused.")
        print(f"::notice::{len(upstream)} upstream commit(s) here; land this PR with a merge commit "
              "(never squash) and the repository's settings are the only thing unverified")
        publish([], ARTIFACT)
        return 0
    if allowed:
        print(f"::notice::{len(upstream)} upstream commit(s): land this PR with a merge commit, never squash")
        publish([], ARTIFACT)
        return 0
    return _fail("No merge commit available", "This PR carries upstream commits and this repository cannot merge one.",
                 f"{len(upstream)} commit(s) here are not ours: {', '.join(c['sha'][:10] for c in upstream[:5])}.\n"
                 "The repository allows no merge commit, so every button it has writes a new SHA.")


def flag_value(argv: list[str], name: str) -> str:
    """The value after ``name`` on the CLI, or "" when it is absent or has nothing after it."""
    if name not in argv:
        return ""
    at = argv.index(name)
    return argv[at + 1] if at + 1 < len(argv) and not argv[at + 1].startswith("--") else ""


def revisions(argv: list[str]) -> tuple[str, str]:
    base = os.environ.get("_HERMES_PUSH_BEFORE", "") if "--merged" in argv else os.environ.get("_HERMES_PR_BASE_SHA", "")
    head = os.environ.get("_HERMES_PUSH_AFTER", "") if "--merged" in argv else os.environ.get("_HERMES_PR_HEAD_SHA", "")
    base = flag_value(argv, "--base") or base
    head = flag_value(argv, "--head") or head
    return base.strip(), (head.strip() or "HEAD")


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    base, head = revisions(argv)
    if not repo or not base or set(base) == {"0"}:
        print("::notice::no base to judge; skipping")
        publish([], ARTIFACT)
        return 0
    return check_merged(repo, base, head) if "--merged" in argv else check_pull_request(repo, base, head)


if __name__ == "__main__":
    sys.exit(main())
