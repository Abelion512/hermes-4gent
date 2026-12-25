#!/usr/bin/env python3
"""Who may author a commit here, in upstream's own order.

Run by the ``Commit author and committer`` job of ``.github/workflows/commit-identity.yml``, on a
pull request. Every commit's author and committer is judged, in this order:

  1. upstream's maintainers and collaborators. A commit they authored is upstream's work whoever
     brought it here, so it passes without asking upstream's refs. GitHub will not let a fork's
     token list another repository's collaborators (403), so the set is read from upstream's own
     history: the logins of the people who wrote upstream's recent commits, plus the repository
     owner. Rank 1 and rank 2 collapse into that one set on purpose; the API that separates them is
     the one that answers 403.
  2. upstream's other contributors. A commit they authored passes only when upstream really has it:
     its SHA is in upstream's main, or in the upstream branch this pull request took. Fork branches
     are named after what they carry (``upstream/merge-x`` for upstream's ``fix/x``), so the branch
     is matched by name once the fork's prefixes are stripped, and by its last path segment, against
     upstream's own branch list. A name never decides alone: the SHA has to be in the ref that name
     resolved to.
  3. the four accounts, which may author anything. A commit of theirs that claims an upstream commit
     it does not carry is the one thing that fails here: upstream's work wearing someone else's
     name.
  4. anyone else is a violation, and so is a committer outside all of the above except GitHub's own
     web-flow signature and the three dependency bots, named one by one.

One identity is denied outright, before any of that: ``denied_identities`` in the data file, which
holds the platform's own ``agent@instinct.com`` and its two spellings. It is checked for both the
author and the committer, and it wins over an alias, so an address listed as an alias cannot make
it pass again.

Prints the violations as TSV (sha, field, name, email, reason) and writes the whole verdict as JSON
to ``--out``. Exit codes: 0 = nothing to fix, 1 = at least one violation, 2 = the check could not
decide (a fetch or a file failed) so the caller must fail closed.
"""

from __future__ import annotations

import argparse
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))

from copy_detection import Finder
from github_api import api_fetch

GIT_TIMEOUT = 180
MAX_BRANCH_CANDIDATES = 3
# The prefixes a fork puts in front of a branch it carries from upstream, and the verbs it puts on
# the name itself ("merge-responses-quota-deadlines" for upstream's "responses-quota-deadlines").
FORK_PREFIXES = ("upstream/", "port/", "cherry/", "cherry-pick/", "reconcile/", "sync/", "merge/")
FORK_VERBS = ("merge-", "port-", "cherry-", "sync-", "reconcile-", "take-")
NOREPLY = re.compile(r"^(?:\d+\+)?(?P<login>[^@+]+)@users\.noreply\.github\.com$", re.IGNORECASE)
CHERRY_PICKED = re.compile(r"\(cherry picked from commit (?P<sha>[0-9a-f]{7,40})\)", re.IGNORECASE)
UPSTREAM_COMMIT = re.compile(r"^Upstream-(?:Commit|SHA):\s*(?P<sha>[0-9a-f]{7,40})\b", re.IGNORECASE | re.MULTILINE)
WEB_FLOW = ("github", "noreply@github.com")
UPSTREAM = "NousResearch/hermes-agent"
ASSOCIATION_RANKS = {"OWNER": "rank1", "MEMBER": "rank1", "COLLABORATOR": "rank2"}


def git(*args: str, cwd: str | None = None) -> subprocess.CompletedProcess[str]:
    return subprocess.run(("git", *args), cwd=cwd, capture_output=True, text=True, encoding="utf-8",
                          errors="replace", stdin=subprocess.DEVNULL, timeout=GIT_TIMEOUT, check=False)


def login_of(email: str) -> str:
    """The GitHub login a noreply address names, or "" for an address that names nobody."""
    found = NOREPLY.match((email or "").strip())
    return found.group("login").lower() if found else ""


def stripped_names(fork_branch: str) -> list[str]:
    """The branch name without the prefixes and verbs a fork adds."""
    names: list[str] = []
    current = fork_branch.strip()
    while current:
        names.append(current)
        trimmed = next((current[len(p):] for p in FORK_PREFIXES if current.startswith(p)), "")
        if not trimmed:
            break
        current = trimmed
    for name in list(names):
        without_verb = next((name[len(v):] for v in FORK_VERBS if name.startswith(v)), "")
        if without_verb:
            names.append(without_verb)
    return list(dict.fromkeys(names))


def branch_candidates(fork_branch: str, upstream_branches: list[str]) -> list[str]:
    """Upstream branches this pull request could have taken, best match first.

    An exact name wins. After that, a branch whose last path segment is the same one: the fork calls
    it ``upstream/merge-responses-quota-deadlines`` where upstream calls it
    ``fix/responses-quota-deadlines``. Nothing here is trusted on its own: every candidate is a ref
    whose commits are then read, so a wrong guess only costs a fetch.
    """
    if not fork_branch or not upstream_branches:
        return []
    known = set(upstream_branches)
    ordered = [name for name in [fork_branch, *stripped_names(fork_branch)] if name in known]
    for name in stripped_names(fork_branch):
        tail = name.split("/")[-1]
        if len(tail) >= 3:
            ordered.extend(b for b in upstream_branches if b.split("/")[-1] == tail)
    return list(dict.fromkeys(ordered))[:MAX_BRANCH_CANDIDATES]


def upstream_branch_names(url: str) -> list[str]:
    started = time.monotonic()
    listed = git("ls-remote", "--heads", url)
    # The job's budget is spent here and in the fetch below, both on upstream's side of the network.
    # Printing the elapsed time keeps a future timeout diagnosable from the log alone.
    print(f"[commit-identity] listed upstream heads in {time.monotonic() - started:.1f}s", file=sys.stderr)
    if listed.returncode != 0:
        return []
    return [line.split("\t", 1)[1].removeprefix("refs/heads/")
            for line in listed.stdout.splitlines() if "\t" in line]


def contained_shas(url: str, branches: list[str], workdir: Path) -> set[str]:
    """Every SHA upstream's main and the candidate branches contain, in one fetch of commits and trees.

    ``--filter=blob:none`` keeps the trees and skips upstream's file contents, so the containment
    test stays local and the copy check can read a file's blob SHA from this same clone instead of
    spending one API call per file.
    """
    workdir.mkdir(parents=True, exist_ok=True)
    git("init", "-q", str(workdir))
    refspecs = ["+refs/heads/main:refs/remotes/upstream/main"]
    refspecs += [f"+refs/heads/{b}:refs/remotes/upstream/branch-{i}" for i, b in enumerate(branches)]
    started = time.monotonic()
    fetched = git("fetch", "-q", "--filter=blob:none", "--no-tags", url, *refspecs, cwd=str(workdir))
    print(f"[commit-identity] fetched upstream refs in {time.monotonic() - started:.1f}s", file=sys.stderr)
    if fetched.returncode != 0:
        raise RuntimeError(f"fetching upstream refs failed: {fetched.stderr.strip()[:400]}")
    return set(git("rev-list", "--all", cwd=str(workdir)).stdout.split())


def claim_shas(message: str) -> list[str]:
    """The upstream commits a message says it carries."""
    body = message or ""
    found = [m.group("sha") for m in CHERRY_PICKED.finditer(body)]
    found += [m.group("sha") for m in UPSTREAM_COMMIT.finditer(body)]
    return list(dict.fromkeys(found))


def git_identity(commit: dict, field: str) -> dict:
    """The git author or committer of an API commit object: the name, the email and the date."""
    return ((commit.get("commit") or {}).get(field) or {})


def login_for(commit: dict) -> str:
    """The GitHub login behind a commit: the API's own resolution, else the noreply address."""
    resolved = ((commit.get("author") or {}).get("login") or "").strip().lower()
    return resolved or login_of(git_identity(commit, "author").get("email", ""))


def rank_of(who: dict, association: str, ctx: dict, *, login: str = "", account: str | None = None) -> str:
    """The rank an identity belongs to, from its own identity and its association with upstream.

    OWNER and MEMBER are rank 1, COLLABORATOR rank 2. CONTRIBUTOR, NONE, or no association at all
    (nobody who never opened a pull request upstream) is rank 4, which has to prove itself against
    upstream's refs.

    A bot or the web-flow identity counts only when the GitHub account behind the field is that
    account too. Its name and address are public strings anyone can type into `git -c user.name=...`
    - the dependabot address is in this repository's own data file - and this rank is accepted
    without any ref check, so the identity string alone would be a way in. No login, or the wrong
    one, falls through to the association test like any other stranger.
    """
    name = (who.get("name") or "").strip()
    email = (who.get("email") or "").strip().lower()
    # The account is the API's own resolution, never the login derived from a noreply address:
    # that address is part of the identity string being checked, so deriving the account from it
    # would accept the very forgery this guards against.
    who_login = (login if account is None else account or "").strip().lower()
    if (name.lower(), email) == ctx["web_flow"]:
        return "web-flow" if who_login == ctx["web_flow_login"] else ""
    if ctx["bots"].get(name.lower()) == email:
        return "bot" if who_login == ctx["bot_logins"].get(name.lower()) else ""
    if email in ctx["accounts"]:
        return "rank3"
    return ASSOCIATION_RANKS.get((association or "").strip().upper(), "")


class Associations:
    """A login's association with upstream, read from the newest pull request that login opened.

    The commit object itself does not carry ``author_association`` (checked: the field is absent),
    and the collaborators endpoint answers 403 to a fork's token. A login's newest upstream pull
    request carries it, and the search index answers one login in one call. A login with no pull
    request upstream has no association to read: that is rank 4, and its SHA decides.
    """

    def __init__(self, fetch, upstream: str = UPSTREAM):
        self.fetch = fetch
        self.upstream = upstream
        self.seen: dict[str, str] = {}
        self.notes: list[str] = []
        # Logins whose association could not be read: an unread field is not a verdict.
        self.unreadable: set[str] = set()

    def __call__(self, login: str) -> str:
        login = (login or "").strip().lower()
        if not login:
            return ""
        if login in self.seen:
            return self.seen[login]
        query = urllib.parse.urlencode({"q": f"repo:{self.upstream} is:pr author:{login}",
                                        "per_page": 1, "sort": "created", "order": "desc"})
        try:
            found = self.fetch(f"/search/issues?{query}")
        except (urllib.error.URLError, ValueError, OSError) as failure:  # a note, never a verdict
            self.notes.append(f"the association of {login} could not be read: {failure}")
            self.unreadable.add(login)
            found = None
        items = (found or {}).get("items") or [] if isinstance(found, dict) else []
        value = str(items[0].get("author_association") or "") if items else ""
        self.seen[login] = value
        return value


def decide(commits: list[dict], ctx: dict, fork_branch: str, upstream_url: str, workdir: Path,
           association=None, finder: Finder | None = None) -> dict:
    """The verdict for the pull request: which commits are upstream's, and which are violations."""
    branches = branch_candidates(fork_branch, upstream_branch_names(upstream_url))
    contained = contained_shas(upstream_url, branches, workdir)
    violations: list[dict] = []
    unverifiable: list[dict] = []
    merge_notes: list[str] = []
    unreadable = getattr(association, "unreadable", set())
    upstream_own: list[dict] = []
    for commit in commits:
        sha = commit["sha"]
        author = git_identity(commit, "author")
        login = login_for(commit)
        account = ((commit.get("author") or {}).get("login") or "").strip().lower()
        assoc = association(login) if association is not None else ""
        denied = ctx.get("denied", {}).get((author.get("email") or "").strip().lower(), "")
        if denied:
            violations.append({"sha": sha, "field": "author", "name": author.get("name", ""),
                               "email": author.get("email", ""),
                               "reason": f"denied identity: {denied}"})
            continue
        rank = rank_of(author, assoc, ctx, login=login, account=account)
        claims = claim_shas((commit.get("commit") or {}).get("message", ""))
        if rank == "rank3":
            if claims and sha not in contained:
                violations.append({"sha": sha, "field": "author", "name": author.get("name", ""),
                                   "email": author.get("email", ""),
                                   "reason": f"claims upstream commit {claims[0][:12]}, which this commit is not"})
                continue
            if finder is not None and len(commit.get("parents") or []) > 1:
                # A merge commit is not a copy: its patch against its first parent is the whole
                # branch it merged, and comparing that against upstream reads thousands of files
                # for a commit whose identity the ranks above have already judged. Its identity is
                # still judged below, like any other commit's; only the copy check skips it.
                merge_notes.append(f"{sha[:12]} is a merge commit; the copy check skips it")
            elif finder is not None:
                copy = finder.check_commit(sha, author.get("date", ""))
                if copy:
                    violations.append({"sha": sha, "field": "author", "name": author.get("name", ""),
                                       "email": author.get("email", ""),
                                       "reason": (f"adds {copy['score']:.0%} of the same lines as upstream commit "
                                                  f"{copy['copy_of'][:12]} ({copy['author']}) in {copy['file']}")})
                    continue
            upstream_own.append({"sha": sha, "rank": "account", "association": assoc})
        elif rank in {"rank1", "rank2", "bot", "web-flow"}:
            upstream_own.append({"sha": sha, "rank": rank, "association": assoc})
        elif sha in contained:
            upstream_own.append({"sha": sha, "rank": "contributor", "association": assoc})
        elif login and login in unreadable:
            # The association read failed, so this identity cannot be judged either way.
            unverifiable.append({"sha": sha, "field": "author", "name": author.get("name", ""),
                                 "email": author.get("email", ""),
                                 "reason": f"the association of {login} could not be read"})
            continue
        else:
            violations.append({"sha": sha, "field": "author", "name": author.get("name", ""),
                               "email": author.get("email", ""),
                               "reason": (f"not one of the four allowed accounts (association {assoc or 'none'}), "
                                          "and upstream's refs do not contain this commit")})
            continue
        committer = git_identity(commit, "committer")
        # The API names the committer account, and upstream maintainers commit with real
        # addresses: reading only a noreply address rejected a maintainer who committed with his
        # own email.
        committer_account = ((commit.get("committer") or {}).get("login") or "").strip().lower()
        committer_login = committer_account or login_of(committer.get("email", ""))
        committer_assoc = association(committer_login) if (association is not None and committer_login) else ""
        committer_denied = ctx.get("denied", {}).get((committer.get("email") or "").strip().lower(), "")
        if committer_denied:
            violations.append({"sha": sha, "field": "committer", "name": committer.get("name", ""),
                               "email": committer.get("email", ""),
                               "reason": f"denied identity: {committer_denied}"})
            continue
        if sha in contained:
            # Upstream's own refs hold this exact commit, so upstream recorded its committer: a
            # committer rewritten here would be a different SHA. Judging the field would accuse
            # upstream of its own commit.
            upstream_own.append({"sha": sha, "rank": "contained", "association": committer_assoc})
            continue
        if rank_of(committer, committer_assoc, ctx, login=committer_login, account=committer_account) == "":
            if committer_login and committer_login in unreadable:
                unverifiable.append({"sha": sha, "field": "committer", "name": committer.get("name", ""),
                                     "email": committer.get("email", ""),
                                     "reason": f"the association of {committer_login} could not be read"})
            else:
                violations.append({"sha": sha, "field": "committer", "name": committer.get("name", ""),
                                   "email": committer.get("email", ""),
                                   "reason": "not one of the four allowed accounts, and not upstream's own"})
    notes = list(getattr(association, "notes", []) or [])
    notes += list(getattr(finder, "notes", []) or [])
    notes += merge_notes
    return {"branches": branches, "contained": len(contained), "violations": violations,
            "unverifiable": unverifiable, "upstream_own": upstream_own, "notes": notes}


def load_ranks(path: Path) -> dict:
    """The ranks' static part: the four accounts, their aliases, and the identities that are not people."""
    ranks = json.loads(path.read_text(encoding="utf-8-sig"))
    accounts = {str(k).lower(): str(v) for k, v in (ranks.get("rank3_accounts") or {}).items()}
    accounts |= {str(k).lower(): str(v) for k, v in (ranks.get("rank3_aliases") or {}).items()}
    bots: dict[str, str] = {}
    web_flow = WEB_FLOW
    for identity in ranks.get("excluded_identities") or {}:
        found = re.match(r"^(?P<name>.+?)\s*<(?P<email>[^>]+)>$", identity)
        if not found:
            continue
        name, email = found.group("name").strip(), found.group("email").strip()
        if name.lower() == "github":
            web_flow = (name.lower(), email.lower())
        else:
            bots[name.lower()] = email.lower()
    # The GitHub account each of those identities signs in as: the name in the data file is the
    # login for a bot, and the web editor commits as `web-flow`. Checked per field, so a commit that
    # only copies the public address is judged as the stranger it is.
    bot_logins = {name: name for name in bots}
    # Identities that may never author or commit here, whatever an alias says: the platform's own
    # ("Instinct Agent <agent@instinct.com>") was an alias for one of the four accounts until
    # 2026-12-24, and two commits written with it passed this gate. The deny list is read first and
    # wins over an alias, so re-adding one cannot reopen that hole.
    denied = {str(k).strip().lower(): str(v) for k, v in (ranks.get("denied_identities") or {}).items()}
    return {"accounts": accounts, "bots": bots, "web_flow": web_flow, "bot_logins": bot_logins,
            "web_flow_login": "web-flow", "denied": denied}


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--commits", required=True, help="JSON file: every commit on the pull request")
    parser.add_argument("--ranks", default=str(Path(__file__).with_name("commit_author_ranks.json")),
                        help="the four ranks as JSON (scripts/ci/commit_author_ranks.json)")
    parser.add_argument("--fork-branch", default="", help="the pull request's head branch")
    parser.add_argument("--upstream-url", required=True, help="upstream's git URL")
    parser.add_argument("--workdir", required=True, help="a scratch directory for the commit-only fetch")
    parser.add_argument("--out", required=True, help="where to write the verdict as JSON")
    parser.add_argument("--api-url", default=os.environ.get("GITHUB_API_URL", "https://api.github.com"),
                        help="the GitHub API base URL")
    parser.add_argument("--token-env", default="GH_TOKEN", help="the environment variable holding the token")
    parser.add_argument("--repo", default="", help="the fork's owner/name, for reading a commit's patch")
    parser.add_argument("--no-copy-check", action="store_true", help="skip the copy check (offline runs)")
    parser.add_argument("--no-association", action="store_true",
                        help="skip the association lookups, so every stranger is judged by its SHA (offline runs)")
    args = parser.parse_args(argv)
    try:
        commits = json.loads(Path(args.commits).read_text(encoding="utf-8-sig"))
        ctx = load_ranks(Path(args.ranks))
        token = os.environ.get(args.token_env, "")
        association = None
        finder = None
        if not args.no_association:
            association = Associations(api_fetch(args.api_url, token))
        if not args.no_copy_check and args.repo:
            finder = Finder(api_fetch(args.api_url, token), UPSTREAM, args.repo, workdir=Path(args.workdir))
        verdict = decide(commits, ctx, args.fork_branch, args.upstream_url, Path(args.workdir),
                         association, finder)
    except (OSError, ValueError, RuntimeError, KeyError, TypeError, AttributeError,
            subprocess.SubprocessError) as failure:
        print(f"::error::the commit identity check could not decide: {failure}", file=sys.stderr)
        return 2
    Path(args.out).write_text(json.dumps(verdict, indent=2) + "\n", encoding="utf-8")
    for note in verdict["notes"]:
        # stderr: stdout is the violation TSV the workflow reads, so a notice printed there
        # would look like a violation line and turn a clean pull request red.
        print(f"::notice::{note}", file=sys.stderr)
    for item in verdict["violations"]:
        print("\t".join([item["sha"], item["field"], item["name"], item["email"], item["reason"]]))
    if verdict.get("unverifiable"):
        # The API could not be read for these identities. Say so and let the workflow ask for a
        # re-run: a gate that cannot see must not accuse.
        for item in verdict["unverifiable"]:
            print(f"::warning::{item['sha'][:12]} {item['field']}: {item['reason']}", file=sys.stderr)
        print(f"::error::could not verify {len(verdict['unverifiable'])} identity field(s): the GitHub API "
              "could not be read (rate limit or server error). Re-run the job.", file=sys.stderr)
        # Leave no verdict behind: the workflow reads an empty verdict as "could not decide" and asks
        # for a re-run, while a verdict with no violations would read as a pass.
        Path(args.out).unlink(missing_ok=True)
        return 2
    print(f"upstream refs read: {', '.join(verdict['branches']) or 'main only'}; "
          f"{len(verdict['upstream_own'])} commit(s) are upstream's own", file=sys.stderr)
    return 1 if verdict["violations"] else 0


if __name__ == "__main__":
    sys.exit(main())
