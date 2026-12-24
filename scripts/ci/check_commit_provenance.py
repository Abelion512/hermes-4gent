#!/usr/bin/env python3
"""Fail a PR whose commit claims upstream provenance it does not keep.

Run by the ``Reject commits that rewrite a taken upstream commit`` step of
``.github/workflows/repo-guards.yml``, on pull requests only. AGENTS.md ("Fork sync: reconcile
first") says upstream work arrives as the whole branch, every commit with its own SHA, merged with
a merge commit, and never as a cherry-pick of a selection. PRs #429, #430 and #431 broke the older
wording by crediting the upstream author in an ``Original-Author:`` trailer while the commit itself
carried his own name, and by naming an ``Upstream-PR:`` with no commit to check at all.

A claim is checked, never trusted:

  - ``Original-Author: Name <email>`` must name the commit's own author.
  - ``Upstream-PR:`` must name a commit too (``Upstream-Commit: <sha>``, or a ``cherry picked
    from`` trailer).
  - ``Upstream-Commit:`` is this repository's own trailer, so it must name a commit this
    repository has, in main's history, and that commit's author must be this commit's author.
  - a ``cherry picked from`` commit that this repository has must have the same author. One it
    does not have is reported, never failed: `-x` records an upstream commit a reconcile has not
    brought here yet, and main's own history already carries such commits (be3f15b2, 07b272ad).

Every cherry-pick is also reported, never failed, as the wrong way in. AGENTS.md takes the whole
upstream branch, so a copy with a new SHA leaves the original out of the ancestry: the compare keeps
counting it missing. A notice names it; the identity gate is the one that turns red.

A commit that claims nothing is his own work — unless its content is upstream's. #466 copied an
upstream patch and credited nobody, so the claim trailers cannot be the only test: every commit
that claims nothing is also compared against upstream's own commits by content
(``scripts/ci/upstream_patch_index.py``), in two tiers — git's stable patch id, then a fingerprint
of the lines the commit adds. A match under a different author fails here; a match under the
commit's own author is a cherry-pick that kept the credit, which the notice above already covers.
No match says nothing (a rewrite that changes the added lines escapes both tiers, which the PR body
states). An author outside the identity set is ``check_contributor_emails.py``'s business, not this
check's. Writes the ``author-preserved`` review status (scripts/ci/review_status.py).

Exit codes: 0 = no claim, or every claim kept the author; 1 = a rewritten or unverifiable claim,
or a commit whose content upstream already has under another author.
"""

from __future__ import annotations

import os
import re
import subprocess
import sys
import time
from pathlib import Path

if __package__ in (None, ""):
    sys.path.insert(0, str(Path(__file__).resolve().parents[2]))

from scripts.ci import upstream_patch_index
from scripts.ci.review_status import action_required, publish

ARTIFACT = "author-preserved"
GIT_TIMEOUT = 120
FETCH_ATTEMPTS = 3

# The trailers this repository writes, and git's own `cherry-pick -x` line.
ORIGINAL_AUTHOR = re.compile(r"^Original-Author:\s*(?P<name>.+?)\s*<(?P<email>[^>]+)>\s*$", re.IGNORECASE | re.MULTILINE)
UPSTREAM_PR = re.compile(r"^Upstream-PR:\s*(?P<ref>\S+)\s*$", re.IGNORECASE | re.MULTILINE)
UPSTREAM_COMMIT = re.compile(r"^Upstream-(?:Commit|SHA):\s*(?P<sha>[0-9a-f]{7,40})\b", re.IGNORECASE | re.MULTILINE)
CHERRY_PICKED = re.compile(r"\(cherry picked from commit (?P<sha>[0-9a-f]{7,40})\)", re.IGNORECASE)
# GitHub's two noreply forms name the same person: <login>@ and <id>+<login>@.
NOREPLY_NUMBERED = re.compile(r"^\d+\+(?P<login>[^@+]+)@users\.noreply\.github\.com$")

HOW_TO_FIX = """\
Bring the branch, not a copy of a commit. Fetch the upstream branch and merge it, so every commit
arrives with its own SHA and its own author:

```
git fetch https://github.com/NousResearch/hermes-agent.git <branch>
git merge --no-ff FETCH_HEAD          # a merge commit; the commits keep their SHAs
```

Cherry-picking a few commits out of that branch, cherry-picking them one by one, and squashing or
rebasing the branch are not ways in: a copy gets a new SHA, so the original never becomes an
ancestor and the compare keeps counting it missing. The content being already there is not proof it
is in; the SHA decides.

Your own follow-up work is a separate commit on top. A claim that names no commit to check
(`Upstream-PR:` alone) cannot be verified: add `Upstream-Commit: <sha>`, or drop the claim.
"""

# The method rule, said once: a cherry-pick is honest about where it came from and still the wrong
# shape to arrive in, so it is a notice and never a failure here.
CHERRY_PICK_IS_NOT_A_WAY_IN = (
    "a cherry-pick is a copy with a new SHA, so the original never becomes an ancestor and the "
    "compare keeps counting it missing. Bring the whole upstream branch and merge it with a merge commit"
)


def _git(*args: str) -> subprocess.CompletedProcess[str]:
    return subprocess.run(("git", *args), capture_output=True, text=True, encoding="utf-8",
                          errors="replace", stdin=subprocess.DEVNULL, timeout=GIT_TIMEOUT, check=False)


def _first_line(text: str) -> str:
    return text.strip().splitlines()[0] if text.strip() else ""


def resolve(rev: str) -> str:
    """The full SHA a revision names, or "" when it names nothing in this repository."""
    if not rev or rev.startswith("-"):
        return ""
    for attempt in range(FETCH_ATTEMPTS):
        found = _git("rev-parse", "--verify", "--quiet", f"{rev}^{{commit}}")
        if found.returncode == 0:
            return found.stdout.strip()
        if attempt:
            break
        time.sleep(1)
        _git("fetch", "--no-tags", "origin", rev)  # a cross-fork PR head is not in the checkout
    return ""


def in_history(sha: str, base: str) -> bool:
    """True when ``sha`` is an ancestor of ``base``: the original commit really is in main."""
    if not sha or not base:
        return False
    return _git("merge-base", "--is-ancestor", sha, base).returncode == 0


def author_of(sha: str) -> tuple[str, str] | None:
    """The mailmap-canonicalized author of a commit, or None when it cannot be read."""
    out = _git("show", "-s", "--format=%aN%x00%aE", sha)
    if out.returncode != 0:
        return None
    name, _, email = out.stdout.rstrip("\n").partition("\x00")
    return (name.strip(), email.strip())


def canon_email(email: str) -> str:
    value = email.strip().lower()
    numbered = NOREPLY_NUMBERED.match(value)
    return f"{numbered.group('login')}@users.noreply.github.com" if numbered else value


def same_author(one: tuple[str, str], other: tuple[str, str]) -> bool:
    """Two author identities are the same person: the name and the email both have to agree."""
    return one[0].strip().lower() == other[0].strip().lower() and canon_email(one[1]) == canon_email(other[1])


def claims_of(message: str) -> dict:
    """What a commit says about where it came from: nothing here is believed, only collected."""
    body = message or ""
    original = ORIGINAL_AUTHOR.search(body)
    pr = UPSTREAM_PR.search(body)
    upstream_shas = [m.group("sha") for m in UPSTREAM_COMMIT.finditer(body)]
    cherry_shas = [m.group("sha") for m in CHERRY_PICKED.finditer(body)]
    return {
        "original_author": (original.group("name").strip(), original.group("email").strip()) if original else None,
        "upstream_pr": pr.group("ref") if pr else None,
        "upstream_shas": list(dict.fromkeys(upstream_shas)),
        "cherry_shas": list(dict.fromkeys(cherry_shas)),
        "shas": list(dict.fromkeys(upstream_shas + cherry_shas)),
    }


def commits(base: str, head: str) -> list[dict]:
    """Every non-merge commit the PR adds, with the author and the message that names its claims."""
    out = _git("log", "--no-merges", "--format=%H%x1f%aN%x1f%aE%x1f%B%x1e", f"{base}..{head}")
    if out.returncode != 0:
        return []
    parsed = []
    for record in out.stdout.split("\x1e"):
        fields = record.strip("\n").split("\x1f", 3)
        if len(fields) != 4 or not fields[0].strip():
            continue
        sha, name, email, message = fields
        parsed.append({"sha": sha.strip(), "author": (name.strip(), email.strip()), "message": message})
    return parsed


UNVERIFIED: list[str] = []  # claims this checkout cannot resolve: reported, never blocking
_UPSTREAM_INDEX: dict | None = None


def _upstream_index() -> dict:
    """Upstream's content index, built once per run; empty when this checkout cannot fetch it.

    A failed fetch is never a finding: an offline or rate-limited runner reports that it could not
    judge content (a notice) instead of failing a PR it cannot read.
    """
    global _UPSTREAM_INDEX
    if _UPSTREAM_INDEX is None:
        head = upstream_patch_index.fetch_upstream()
        if not head:
            UNVERIFIED.append("upstream's commits could not be fetched, so copied content could not be compared")
            _UPSTREAM_INDEX = {}
        else:
            _UPSTREAM_INDEX = upstream_patch_index.load_or_build("FETCH_HEAD")
            if not _UPSTREAM_INDEX:
                UNVERIFIED.append("upstream's commits could not be indexed, so copied content could not be compared")
    return _UPSTREAM_INDEX


def _content_problems(commit: dict, index: dict, short: str) -> list[str]:
    """The finding for a commit whose content upstream already has under another author.

    A match under the same author is the normal cherry-pick: the copy kept the credit, and this
    check has nothing to say. A match under a different author is the copy that credits nobody.
    """
    match = upstream_patch_index.lookup(index, commit["sha"]) if index else None
    if not match:
        return []
    upstream_sha, tier = match
    upstream_author = author_of(upstream_sha)
    if upstream_author is None:
        UNVERIFIED.append(f"{short} matches upstream commit {upstream_sha[:10]} ({tier}), whose author "
                          "this checkout cannot read")
        return []
    if same_author(upstream_author, commit["author"]):
        return []
    return [f"{short} carries the content of upstream commit {upstream_sha[:10]} ({tier}) by "
            f"{upstream_author[0]} <{upstream_author[1]}>, but its author is "
            f"{commit['author'][0]} <{commit['author'][1]}> — bring upstream's branch and merge it, "
            f"so {upstream_sha[:10]} arrives with its own SHA and author"]


def problems(base: str, head: str, *, content: bool = False) -> list[str]:
    """Every claim the PR does not keep, in the words the reader needs to fix it.

    *content* turns on the tier that compares an unclaimed commit's content against upstream's.
    It needs a fetch of upstream, so it is off unless the caller asks for it (the workflow does).
    """
    found: list[str] = []
    unverified = UNVERIFIED
    index = _upstream_index() if content else {}
    for commit in commits(base, head):
        claims = claims_of(commit["message"])
        short = commit["sha"][:10]
        if not claims["original_author"] and not claims["upstream_pr"] and not claims["shas"]:
            # No claim. Its content is still checked: a copy that credits nobody is the case this
            # tier exists for (#466). Nothing is said about a commit upstream does not have.
            found.extend(_content_problems(commit, index, short))
            continue
        if claims["original_author"] and not same_author(claims["original_author"], commit["author"]):
            name, email = claims["original_author"]
            found.append(f"{short} says it carries {name} <{email}>, but its author is "
                         f"{commit['author'][0]} <{commit['author'][1]}>")
        if claims["upstream_pr"] and not claims["upstream_shas"] and not claims["cherry_shas"]:
            found.append(f"{short} claims {claims['upstream_pr']} but names no commit to check "
                         "(add `Upstream-Commit: <sha>`, or take the commit itself)")
        for claim in claims["upstream_shas"]:
            resolved = resolve(claim)
            if not resolved:
                found.append(f"{short} names upstream commit {claim}, which is not in this repository")
                continue
            claimed_author = author_of(resolved)
            if claimed_author is None:
                unverified.append(f"{short} names commit {claim}, whose author this checkout cannot read")
            elif not same_author(claimed_author, commit["author"]):
                found.append(f"{short} names commit {claim} by {claimed_author[0]} "
                             f"<{claimed_author[1]}>, but carries {commit['author'][0]} <{commit['author'][1]}>")
            if not in_history(resolved, base):
                found.append(f"{short} names upstream commit {claim}, which is not in main's history")
        for claim in claims["cherry_shas"]:
            resolved = resolve(claim)
            if not resolved:
                unverified.append(f"{short} cherry-picks {claim}, which this repository does not have. "
                                  f"{CHERRY_PICK_IS_NOT_A_WAY_IN}")
                continue
            claimed_author = author_of(resolved)
            if claimed_author is None:
                unverified.append(f"{short} is a cherry-pick of {claim}, whose author this checkout cannot read: "
                                  f"{CHERRY_PICK_IS_NOT_A_WAY_IN}")
                continue
            if not same_author(claimed_author, commit["author"]):
                found.append(f"{short} cherry-picks {claim} by {claimed_author[0]} "
                             f"<{claimed_author[1]}>, but carries {commit['author'][0]} <{commit['author'][1]}>")
            unverified.append(f"{short} is a cherry-pick of {claim}: {CHERRY_PICK_IS_NOT_A_WAY_IN}")
    return found


def flag_value(argv: list[str], name: str) -> str:
    """The value after ``name`` on the CLI, or "" when it is absent or has nothing after it."""
    if name not in argv:
        return ""
    at = argv.index(name)
    return argv[at + 1] if at + 1 < len(argv) and not argv[at + 1].startswith("--") else ""


def revisions(argv: list[str]) -> tuple[str, str]:
    """The base and head to judge: the CLI, then CI's event variables, then the local checkout."""
    base = flag_value(argv, "--base") or os.environ.get("_HERMES_PR_BASE_SHA", "")
    head = flag_value(argv, "--head") or os.environ.get("_HERMES_PR_HEAD_SHA", "")
    head = head.strip() or "HEAD"
    resolved_head = resolve(head)
    if not base.strip():
        merge_base = _git("merge-base", "origin/main", resolved_head or "HEAD")
        base = merge_base.stdout.strip() if merge_base.returncode == 0 else ""
    return resolve(base.strip()) or base.strip(), resolved_head


def main(argv: list[str] | None = None) -> int:
    argv = list(sys.argv[1:] if argv is None else argv)
    base, head = revisions(argv)
    if not head or not base:
        summary = "The PR's commits could not be resolved, so the author check could not run."
        publish(action_required("author preserved", "Author check could not run", summary,
                                "Re-run the job; the check cannot pass without the PR's commits.",
                                f"base={base!r} head={head!r}"), ARTIFACT)
        print(f"::error::{summary}")
        return 1
    content = "--content" in argv or os.environ.get("_HERMES_CHECK_COPIED_CONTENT") == "1"
    found = problems(base, head, content=content)
    for line in UNVERIFIED:
        print(f"::notice::{line}")
    if not found:
        print(f"::notice::Every upstream claim keeps its author ({base[:10]}..{head[:10]})")
        publish([], ARTIFACT)
        return 0
    publish(action_required("author preserved", "Author not preserved",
                            "This PR rewrites or cannot prove the author of a commit it took from upstream.",
                            HOW_TO_FIX, "\n".join(f"- {line}" for line in found)), ARTIFACT)
    print()
    for line in found:
        print(f"::error::{line}")
    print()
    print("AGENTS.md, 'Fork sync: reconcile first': a taken commit keeps its author and its SHA.")
    print(HOW_TO_FIX)
    return 1


if __name__ == "__main__":
    sys.exit(main())
