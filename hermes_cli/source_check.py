"""Passive source update decisions for one exact installation and profile.

No fetch, lock repair, or Git writes. Desktop, CLI, and dashboard share this owner.
"""
from __future__ import annotations

import json
import logging
import os
import shutil
import subprocess
import time
from dataclasses import dataclass
from pathlib import Path
from typing import Optional
from urllib.parse import quote
import urllib.error
import urllib.request

from hermes_constants import get_hermes_home
from hermes_cli.source_releases import OFFICIAL_REPOSITORY, _GITHUB_ORIGIN, resolve_source_target

logger = logging.getLogger(__name__)
UPDATE_AVAILABLE_NO_COUNT = -1
_UPDATE_CHECK_CACHE_SECONDS = 24 * 3600
# A failed check retries soon: the changelog it could not read is one fetch away, and a stale
# failure must not outlive the moment that caused it.
_UPDATE_CHECK_FAILURE_CACHE_SECONDS = 5 * 60
_RUNTIME_LOOKUP_SECONDS = 8.0
# The compare endpoint carries every commit and file it lists: a long gap overflows any
# fixed read. Too large is a named error, never a silently truncated body.
_COMPARE_READ_LIMIT = 32 * 1024 * 1024
# One page of the commits feed, the fallback list when the compare cannot be read.
_RECENT_COMMITS_LIMIT = 20


def _quiet(fn, default=None):
    try:
        return fn()
    except Exception:
        return default


def source_git_env() -> dict[str, str]:
    """Keep read-only Git probes in their explicit cwd, not an inherited worktree.

    No probe may lazy-fetch from a partial clone's promisor remote: asking about
    an upstream tip the clone never fetched would download its history, and the
    probe timeout kills only git itself, orphaning the fetch (see NO_LAZY_FETCH_ENV).
    """
    from hermes_cli._subprocess_compat import NO_LAZY_FETCH_ENV, noninteractive_git_env

    env = noninteractive_git_env()
    # Pathspec-mode overrides change how every probe's path arguments match
    # (GIT_LITERAL_PATHSPECS turns a ":(literal)" magic prefix into filename text).
    for key in ("GIT_DIR", "GIT_WORK_TREE", "GIT_COMMON_DIR", "GIT_INDEX_FILE",
                "GIT_OBJECT_DIRECTORY", "GIT_ALTERNATE_OBJECT_DIRECTORIES", "GIT_SHALLOW_FILE", "GIT_NAMESPACE",
                "GIT_LITERAL_PATHSPECS", "GIT_GLOB_PATHSPECS", "GIT_NOGLOB_PATHSPECS", "GIT_ICASE_PATHSPECS"):
        env.pop(key, None)
    env["GIT_OPTIONAL_LOCKS"] = "0"
    env.update(NO_LAZY_FETCH_ENV)
    return env


_GIT_TEXT_KW = {"text": True, "encoding": "utf-8", "errors": "replace"}

# One deadline for the downgrade guard's git probes, not one timeout each (#148759, #155862).
# The probes outlived the callers that run this check (`hermes --version` 15 s, Desktop's
# hermes:api 30 s). What they cannot answer inside the budget stays unknown — the guard's documented
# "a target it cannot read is never a reason to refuse" — and the caller falls through to the GitHub
# verdict it already consults.
_GUARD_BUDGET_SECONDS = 5.0
_MIN_PROBE_SECONDS = 0.25  # below this a spawn is a guaranteed kill: answer "unknown" instead


def _guard_probe_run(argv, *, timeout: float, cwd=None, env=None) -> Optional[subprocess.CompletedProcess]:
    """Run one guard probe: its ``CompletedProcess``, or ``None`` for "unknown".

    `bounded_probe_run`'s contract is what makes the budget mean something: a ``CompletedProcess``
    when the child finished inside *timeout* (any exit code), ``None`` on timeout, spawn failure or
    an unusable git, never raising. The guard reads ``None`` as unknown, its own documented "a target
    it cannot read is never a reason to refuse". A killed probe must never look like a definite
    "not an ancestor". Owned: a caller that exits mid-probe (Desktop kills a `--version` it gave
    up on) takes git with it instead of leaving it walking packs under init.
    """
    from hermes_cli._subprocess_compat import bounded_probe_run

    return bounded_probe_run(argv, timeout=timeout, cwd=cwd, env=env, owned=True)


def _git_run(args: list[str], *, cwd: Optional[Path] = None, timeout: float = 5, text: bool = True,
             git: str = "git"):
    """Read Git state without prompts, optional index writes, or inherited targeting."""
    from hermes_cli._subprocess_compat import _git_argv0_unusable, windows_hide_flags

    if _git_argv0_unusable([git], cwd=cwd):
        return None
    kwargs: dict = {"creationflags": windows_hide_flags(), "env": source_git_env(), "stdin": subprocess.DEVNULL}
    try:
        return subprocess.run(
            [git, *args], capture_output=True, timeout=timeout, cwd=str(cwd) if cwd is not None else None,
            **(_GIT_TEXT_KW if text else {}), **kwargs, check=False)
    except Exception:
        return None


def remote_git_run(argv: list[str], *, cwd, timeout: float) -> Optional[subprocess.CompletedProcess]:
    """A git command that talks to a remote, or None when it timed out (spawn failure raises).

    ``ls-remote`` forks ``git remote-https``. The passive update check runs it from a daemon
    thread, so over a slow network a plain ``subprocess.run`` child outlived the CLI on ``/exit``
    together with its helper, and a timeout killed only ``git``. Owned (``bounded_probe_run``),
    the group dies with this process however it exits, and a timeout kills all of it.
    """
    from hermes_cli._subprocess_compat import bounded_probe_run

    return bounded_probe_run(argv, timeout=timeout, cwd=str(cwd) if cwd is not None else None,
                             env=source_git_env(), raise_on_spawn_failure=True, owned=True)


def _git_stdout(args: list[str], *, cwd: Path, timeout: int = 5, git: str = "git") -> Optional[str]:
    result = _git_run(args, cwd=cwd, timeout=timeout, git=git)
    if result is None or result.returncode != 0:
        return None
    return (result.stdout or "").strip()


def _git_ok(args: list[str], **kw) -> bool:
    """True when ``git <args>`` ran and exited 0 (output discarded)."""
    result = _git_run(args, text=False, **kw)
    return result is not None and result.returncode == 0


def _git_count(args: list[str], *, cwd: Path, git: str = "git") -> Optional[int]:
    """``int`` of a successful ``git rev-list --count``-style command, else None."""
    result = _git_run(args, cwd=cwd, git=git)
    if result is not None and result.returncode == 0:
        return _quiet(lambda: int(result.stdout.strip()))
    return None


def _is_full_sha(value: Optional[str]) -> bool:
    return isinstance(value, str) and len(value) == 40 and all(c in "0123456789abcdefABCDEF" for c in value)


def _github_compare(current_rev: str, target_rev: str, repository: str = OFFICIAL_REPOSITORY) -> Optional[dict]:
    # Do not memoize this separately: force must bypass failed AND successful network results.
    if not (_is_full_sha(current_rev) and _is_full_sha(target_rev)):
        return None
    payload = _quiet(lambda: json.loads(_request(
        f"https://api.github.com/repos/{repository}/compare/{current_rev}...{target_rev}",
        max_bytes=_COMPARE_READ_LIMIT)))
    return payload if isinstance(payload, dict) else None


def _github_compare_behind(current_rev: str, target_rev: str, repository: str = OFFICIAL_REPOSITORY) -> Optional[int]:
    payload = _github_compare(current_rev, target_rev, repository)
    ahead = payload.get("ahead_by") if payload else None
    return ahead if isinstance(ahead, int) and not isinstance(ahead, bool) and ahead >= 0 else None


def _request(url: str, accept: str = "application/vnd.github+json", *, max_bytes: int = 2 * 1024 * 1024) -> str:
    """GET an api.github.com resource with the credential ladder in hermes_cli.github_api.

    A token GitHub rejects drops this request to anonymous rather than failing the
    check on a stale credential: 401, or a 403 that is not a spent rate limit (a
    suspended or restricted account's token, still printed by ``gh auth token``, #134335).
    """
    from hermes_cli.github_api import github_token

    token = github_token()
    try:
        return _request_with(url, accept, token, max_bytes=max_bytes)
    except urllib.error.HTTPError as exc:
        spent = exc.headers is not None and exc.headers.get("x-ratelimit-remaining") == "0"
        if token is None or exc.code not in (401, 403) or spent:
            exc.hermes_authenticated = token is not None  # which quota a 403/429 spent
            raise
        logger.debug("GitHub rejected the configured token; retrying anonymously")
    try:
        return _request_with(url, accept, None, max_bytes=max_bytes)
    except urllib.error.HTTPError as exc:
        exc.hermes_authenticated = False
        raise


def _request_with(url: str, accept: str, token: str | None, max_bytes: int = 2 * 1024 * 1024) -> str:
    headers = {"Accept": accept, "User-Agent": "hermes-update-check"}
    if token:
        headers["Authorization"] = f"Bearer {token}"
    req = urllib.request.Request(url, headers=headers)
    with urllib.request.urlopen(req, timeout=10) as response:
        body = response.read(max_bytes + 1)
    if len(body) > max_bytes:
        # A truncated body would fail to parse and be swallowed as "no answer"; name it instead.
        raise ValueError(f"response from {url} exceeds {max_bytes} bytes")
    return body.decode("utf-8-sig").strip()


def _branch_tip(repository: str | None, branch: str, root: Path, git: str,
                remote: str = "origin") -> tuple[str | None, bool, str | None]:
    """``(sha, missing, failure)``: ``missing`` only on a confirmed empty advertisement;
    ``failure`` names why no tip could be read, for the user-facing message."""
    # A successful empty ref advertisement alone proves a branch was deleted.
    # GitHub 404 can also mean a private repository: it must not heal a branch.
    failure = None
    if repository:
        from hermes_cli.github_api import describe_github_failure, github_token
        try:
            sha = _request(f"https://api.github.com/repos/{repository}/commits/{quote(branch, safe='')}",
                           "application/vnd.github.sha")
        except Exception as exc:
            sha = None
            failure = describe_github_failure(exc, authenticated=github_token() is not None)
        if _is_full_sha(sha):
            return sha, False, None
        if failure is None:
            failure = "api.github.com returned no commit for the branch."
        if branch == "main" and remote == "origin":
            return None, False, failure
    try:
        result = remote_git_run([git, "ls-remote", "--exit-code", "--heads", remote, f"refs/heads/{branch}"],
                                cwd=root, timeout=10)
    except OSError:
        result = None
    if result is None:
        return None, False, failure or f"`git ls-remote {remote}` could not run."
    sha = result.stdout.split()[0] if result.returncode == 0 and result.stdout else None
    if _is_full_sha(sha):
        return sha, False, None
    if result.returncode == 2:
        return None, True, None
    detail = (result.stderr or "").strip().splitlines()
    return None, False, failure or (f"`git ls-remote {remote}` failed: {detail[-1]}" if detail
                                    else f"`git ls-remote {remote}` returned no tip.")


def _commit_rows(entries) -> list[dict]:
    """Commit rows in the order the payload lists them: ``{sha, summary, author, at}``."""
    from datetime import datetime
    rows = []
    for entry in entries if isinstance(entries, list) else []:
        if not isinstance(entry, dict) or not isinstance(entry.get("sha"), str):
            continue
        commit = entry.get("commit") or {}
        when = (commit.get("committer") or {}).get("date") or ""
        at = _quiet(lambda: int(datetime.fromisoformat(when).timestamp() * 1000), 0)
        rows.append({"sha": entry["sha"], "summary": str(commit.get("message", "")).split("\n", 1)[0],
                     "author": str((commit.get("author") or {}).get("name", "")), "at": at})
    return rows


def _commits(payload: dict | None) -> list[dict]:
    """Newest-first rows from a compare payload, which lists its commits oldest first."""
    return _commit_rows((payload or {}).get("commits"))[::-1]


def _recent_commits(repository: str | None, branch: str | None,
                    limit: int = _RECENT_COMMITS_LIMIT) -> list[dict]:
    """Newest-first rows from the commits feed: the fallback when the compare cannot be read.

    The compare endpoint answers the exact "what am I missing" list, but its body grows with the
    gap: a checkout that sat unupdated for weeks is hundreds of commits and tens of megabytes, and
    a read that fails there leaves the update overlay with no rows at all. The commits feed is one
    small page naming the same newest changes, so the overlay lists them instead of nothing.
    """
    if not repository or not branch:
        return []
    url = (f"https://api.github.com/repos/{repository}/commits"
           f"?sha={quote(branch, safe='')}&per_page={limit}")
    payload = _quiet(lambda: json.loads(_request(url)))
    return _commit_rows(payload)[:limit]


@dataclass(frozen=True)
class _Checkout:
    """Read-only facts about the checkout under test, gathered once per check."""
    root: Path
    git: str
    embedded: Optional[str]
    head: Optional[str]
    current_branch: Optional[str]
    origin: str
    repository: Optional[str]


def _read_json(path: Path):
    return _quiet(lambda: json.loads(path.read_text(encoding="utf-8-sig")))


def _unsupported_reason(stamp: dict, root: Path, *, explicit_root: bool, embedded: Optional[str]) -> Optional[dict]:
    """Fields explaining why this install cannot self-update from Git, or None when it can."""
    from hermes_cli.config import detect_install_method
    from hermes_cli.update_contract import COMMIT_BUILD_UPDATE_MESSAGE

    if stamp.get("source") == "commit-build":
        return {"reason": "commit-build", "message": COMMIT_BUILD_UPDATE_MESSAGE}
    if stamp.get("payload") in {"bundled", "light", "runtime"} or (
            not explicit_root and detect_install_method(root) in {"docker", "apt"}):
        return {"reason": "not-a-git-checkout"}
    if not embedded and not (root / ".git").exists():
        return {"reason": "not-a-git-checkout", "message": "This install has no git checkout to update."}
    if stamp.get("updateMechanism") not in (None, "self") and not embedded:
        return {"reason": "update-root-steward-owned-git-tree",
                "message": "This installation is managed by its install method; use its updater.", "advice": "git pull"}
    return None


def _installed_git(git: str) -> str:
    """``git`` as given, unless it is a bare ``git`` PATH lacks: then the git ``hermes update`` runs.

    A Windows source install's only git is often the copy install.ps1 staged in PM's store, which
    is on PATH only inside ``hermes update`` (``expose_pm_git``). Desktop and the dashboard pass a
    bare ``git`` there, it dies with WinError 2, and the check reports ``head-unavailable``, which
    Desktop shows as "couldn't reach the update server" while ``hermes update`` works.
    """
    if git != "git" or shutil.which(git):
        return git
    from hermes_cli.update_pause_record import _git_executable

    return _git_executable()


def _read_checkout(root: Path, git: str, embedded: Optional[str]) -> _Checkout:
    """The checkout's identity: three git processes, paid only when the cache cannot answer.

    ``git status`` is deliberately absent. Nothing reads a worktree-dirty flag from this check
    (``hermes update`` has its own gate in ``update_cmd_git``), and on a slow filesystem the
    untracked scan is the most expensive probe of the three: measured over 15 s on a phone, for
    a field the version check never reports.
    """
    # An embedded revision has no checkout to ask: it always tracks the official repository.
    head = embedded or _git_stdout(["rev-parse", "HEAD"], cwd=root, git=git)
    current_branch = None if embedded else _git_stdout(["rev-parse", "--abbrev-ref", "HEAD"], cwd=root, git=git)
    origin = "" if embedded else (_git_stdout(["remote", "get-url", "origin"], cwd=root, git=git) or "")
    match = _GITHUB_ORIGIN.fullmatch(origin)
    repository = OFFICIAL_REPOSITORY if embedded else (match[1] if match else None)
    return _Checkout(root, git, embedded, head, current_branch, origin, repository)


def _configured_branch(desktop_config) -> Optional[str]:
    value = desktop_config.get("branch") if isinstance(desktop_config, dict) else None
    return (value.strip() or None) if isinstance(value, str) else None


def _checked_out_branch(current_branch: Optional[str], fallback: Optional[str]) -> Optional[str]:
    """The checkout's branch, or ``fallback`` when detached or unreadable."""
    return current_branch if current_branch and current_branch != "HEAD" else fallback


_STAMP_TEXT_BYTES = 4096


def _git_state_dirs(root: Path) -> Optional[tuple[Path, Path]]:
    """``(git dir, common dir)`` for *root*, read from disk: no git process.

    ``.git`` is the directory itself or a ``gitdir:`` pointer (linked worktree, submodule).
    HEAD belongs to the worktree and lives in the git dir; refs, packed-refs and config live in
    the common dir that ``commondir`` names.
    """
    dot = root / ".git"
    try:
        if dot.is_dir():
            git_dir = dot
        elif dot.is_file():
            text = dot.read_text(encoding="utf-8-sig", errors="replace").strip()
            if not text.startswith("gitdir:"):
                return None
            git_dir = Path(os.path.normpath(root / text[len("gitdir:"):].strip()))
        else:
            return None
        commondir = git_dir / "commondir"
        common_dir = (Path(os.path.normpath(git_dir / commondir.read_text(encoding="utf-8-sig", errors="replace").strip()))
                      if commondir.is_file() else git_dir)
    except OSError:
        return None
    return git_dir, common_dir


def _checkout_stamp(root: Path, embedded: Optional[str]) -> Optional[dict]:
    """A cheap fingerprint of the checkout's Git state: stats and small reads, never a git process.

    The cache below answers only while this fingerprint is unchanged, so the local probes run
    again when HEAD, a ref, packed-refs or the remote config actually changed. That is the real
    reason to re-read the checkout: a TTL would either report a stale HEAD for the rest of the
    day or keep paying for probes that cannot have learned anything. A phone-sized checkout
    spends seconds per git process, and four of them sat inside the dashboard's 15 s dial budget.
    """
    if embedded:
        return {"embedded": embedded}
    dirs = _git_state_dirs(root)
    if dirs is None:
        return None
    git_dir, common_dir = dirs
    paths = [git_dir / "HEAD", git_dir / "config.worktree", common_dir / "packed-refs", common_dir / "config"]
    refs = common_dir / "refs"
    if refs.is_dir():
        paths.extend(sorted(path for path in refs.rglob("*") if path.is_file()))
    entries = []
    for path in paths:
        try:
            stat = path.stat()
            # The text makes a loose ref exact: a rewritten ref of the same length within one
            # timestamp tick would otherwise look unchanged. Larger files fall back to the stat.
            text = (path.read_text(encoding="utf-8-sig", errors="replace").strip()
                    if stat.st_size <= _STAMP_TEXT_BYTES else "")
        except OSError:
            continue
        entries.append([str(path), stat.st_mtime_ns, stat.st_size, text])
    return {"gitDir": str(git_dir), "files": entries}


def _cached_record(cache_file: Path, request: dict, stamp: Optional[dict], now: float) -> Optional[dict]:
    """The still-fresh cache record for exactly this request and checkout state, else None.

    A hit answers without a single git process: *request* holds the facts this call supplies
    (root, home, channel, branch overrides) and *stamp* says whether the checkout moved since the
    record was written. The record's own identity must agree with those facts too, so a status
    written under another channel protocol or another branch selection is never served.
    Failures expire sooner so a transient network error does not hide updates for a day.
    """
    cached = _read_json(cache_file)
    identity = cached.get("identity") if isinstance(cached, dict) else None
    if not (isinstance(cached, dict) and cached.get("request") == request and cached.get("stamp") == stamp
            and isinstance(identity, dict)
            and all(identity.get(key) == value for key, value in request.items() if key in identity)
            and isinstance(cached.get("status"), dict) and cached["status"].get("supported") is True):
        return None
    status = cached.get("status", {})
    # A compare that failed is a failure even though it carries no ``error``: the count is unknown
    # (``behindReason``) and the rows are missing. Serving that for a day would hide a changelog the
    # next check could read, so it expires on the failure TTL like any other failed check.
    failed = bool(status.get("error") or status.get("behindReason"))
    ttl = _UPDATE_CHECK_FAILURE_CACHE_SECONDS if failed else _UPDATE_CHECK_CACHE_SECONDS
    ts = cached.get("ts")
    return cached if isinstance(ts, (float, int)) and 0 <= now - ts < ttl else None


def _cached_checkout(root: Path, git: str, embedded: Optional[str], record: dict) -> _Checkout:
    """The checkout facts a cache hit already holds, rebuilt without reading the checkout."""
    identity, status = record.get("identity") or {}, record.get("status") or {}
    origin = str(identity.get("origin") or "")
    match = _GITHUB_ORIGIN.fullmatch(origin)
    return _Checkout(root, git, embedded, identity.get("head"), status.get("currentBranch"), origin,
                     OFFICIAL_REPOSITORY if embedded else (match[1] if match else None))


def _keep_last_good(result: dict, cache_file: Path, request: dict, stamp: Optional[dict], now: float) -> dict:
    """A read that failed must not erase the list the last good read produced.

    The stored success keeps its rows and the moment they were read (``listReadAt``); this failure
    adds its reason and its own timestamp (``listFailedAt``) so the dialog can show the last real
    changelog with its time and say the newest read failed. The merged record still expires on the
    failure TTL, so the next check retries soon instead of serving the old list for a day.
    """
    if stamp is None or not (result.get("error") or result.get("behindReason")):
        return result
    # The commits feed answered this time: those rows are newer than anything stored, so they win.
    if result.get("commits"):
        return result
    record = _read_json(cache_file)
    previous = record.get("status") if isinstance(record, dict) else None
    if not (isinstance(record, dict) and isinstance(previous, dict)
            and record.get("request") == request and record.get("stamp") == stamp
            and previous.get("supported") is True and not previous.get("error")
            and isinstance(previous.get("commits"), list) and previous["commits"]):
        return result
    merged = dict(previous)
    for key in ("behind", "updateAvailable", "targetSha", "branch", "channel"):
        if key in result:
            merged[key] = result[key]
    merged["listFailedAt"] = int(now * 1000)
    merged["listReadAt"] = previous.get("fetchedAt")
    merged["fetchedAt"] = int(now * 1000)
    if result.get("behindReason"):
        merged["behindReason"] = result["behindReason"]
    if result.get("error"):
        merged["error"] = result["error"]
    return merged


def _write_cache(cache_file: Path, identity: dict, request: dict, stamp: dict, now: float, result: dict) -> None:
    try:
        from utils import atomic_json_write
        cache_file.parent.mkdir(parents=True, exist_ok=True)
        atomic_json_write(cache_file, {"identity": identity, "request": request, "stamp": stamp,
                                       "ts": now, "status": result})
    except OSError as exc:
        # A cache that cannot be written is why the next check pays the probes again: it belongs
        # in the gateway log, not in a debug line nobody reads.
        logger.warning("Could not cache source check: %s", exc)


def _list_directory(directory: str, listed: dict, root_listing, listing) -> bool:
    """Fill ``listed[path]`` for *directory* and each parent, root first, by walking tree entries by
    name. False when a listing could not be read (no claim either way); a directory this tree does
    not have is simply not listed."""
    if "" not in listed:
        entries = root_listing()
        if entries is None:
            return False
        listed[""] = entries
    here = ""
    for part in filter(None, directory.split("/")):
        child = f"{here}/{part}".lstrip("/")
        if child not in listed:
            sub = next((e.get("sha") for e in listed[here] if isinstance(e, dict) and e.get("path") == part
                        and e.get("type") == "tree" and isinstance(e.get("sha"), str)), None)
            if sub is None:
                return True
            entries = listing(sub)
            if entries is None:
                return False
            listed[child] = entries
        here = child
    return True


def _read_runtime_verdict(repository: str, sha: str) -> Optional[bool]:
    """Read the tree and at most four schema blobs at once, within one lookup deadline."""
    from contextvars import copy_context
    from fnmatch import fnmatchcase
    from itertools import islice
    from queue import Empty, Queue
    from threading import Thread

    from hermes_cli.update_downgrade_guard import SCHEMA_SOURCES, defines_runtime

    deadline = time.monotonic() + _RUNTIME_LOOKUP_SECONDS
    replies: Queue[Optional[str]] = Queue()

    def launch(url: str, *, api: bool = False) -> None:
        def read() -> None:
            replies.put(_quiet(lambda: _request(url) if api else _request_with(url, "*/*", None)))

        # A socket timeout alone does not bound a response that keeps trickling bytes. Daemon
        # workers let --version return at the deadline without waiting for stalled downloads.
        Thread(target=copy_context().run, args=(read,), daemon=True).start()

    def receive() -> Optional[str]:
        remaining = deadline - time.monotonic()
        if remaining <= 0:
            raise Empty
        return replies.get(timeout=remaining)

    def listing(ref: str) -> Optional[list]:
        launch(f"https://api.github.com/repos/{repository}/git/trees/{ref}", api=True)
        tree = _quiet(lambda: json.loads(receive() or ""))
        entries = tree.get("tree") if isinstance(tree, dict) and not tree.get("truncated") else None
        return entries if isinstance(entries, list) else None

    try:
        # Only the directories SCHEMA_SOURCES names, one small listing each (a recursive listing of a
        # release is several MiB): the root today, hermes_agent/ and its hermes_state/ after the move,
        # and the SQLite backend's folder.
        listed: dict[str, list] = {}
        for directory in dict.fromkeys(pattern.rpartition("/")[0] for pattern in SCHEMA_SOURCES):
            if not _list_directory(directory, listed, lambda: listing(sha), listing):
                return None
        paths = [f"{prefix}/{e['path']}".lstrip("/") for prefix, entries in listed.items() for e in entries
                 if isinstance(e, dict) and e.get("type") == "blob" and isinstance(e.get("path"), str)]
        paths = [path for path in paths if any(fnmatchcase(path, p) for p in SCHEMA_SOURCES)]
        if not paths:
            return None  # not a recognised Hermes tree: no claim either way
        urls = iter(f"https://raw.githubusercontent.com/{repository}/{sha}/{quote(path)}" for path in paths)
        pending = 0
        for url in islice(urls, 4):
            launch(url)
            pending += 1
        while pending:
            text = receive()
            if text is None:
                return None  # an unread module may hold the marker
            if defines_runtime([text]):
                return False
            pending -= 1
            url = next(urls, None)
            if url is not None:
                launch(url)
                pending += 1
        return True
    except Empty:
        return None


def _github_predates_runtime(repository: str, sha: str, cache_file: Path) -> Optional[bool]:
    """Read an unfetched release without Git writes. Definite verdicts are immutable per SHA;
    unknown verdicts expire so passive cache hits do not repeatedly contact an unreachable GitHub.
    Schema blobs use raw.githubusercontent.com rather than spending the anonymous API quota."""
    known = _read_json(cache_file)
    known = known if isinstance(known, dict) else {}
    cached = known.get(sha)
    if isinstance(cached, bool):
        return cached
    now = time.time()
    retry_at = cached.get("retryAt") if isinstance(cached, dict) else None
    if isinstance(retry_at, (int, float)) and now < retry_at:
        return None
    verdict = _read_runtime_verdict(repository, sha)
    try:
        from utils import atomic_json_write
        cache_file.parent.mkdir(parents=True, exist_ok=True)
        atomic_json_write(cache_file, {**known, sha: verdict if verdict is not None else
                                      {"retryAt": time.time() + _UPDATE_CHECK_FAILURE_CACHE_SECONDS}})
    except OSError as exc:
        logger.debug("Could not cache the release schema verdict: %s", exc)
    return verdict


def _update_refuses(co: _Checkout, target: str, home: Path) -> bool:
    """The updater's downgrade refusal, asked read-only. An embedded checkout has no git to ask."""
    if co.embedded:
        return False
    from hermes_cli.update_downgrade_guard import would_refuse

    # The budget covers git only: it starts on the first probe, not before would_refuse's ledger
    # scan, which opens session stores and can take seconds on a large home.
    deadline: Optional[float] = None

    def run(args: list[str]) -> Optional[subprocess.CompletedProcess]:
        nonlocal deadline
        now = time.monotonic()
        if deadline is None:
            deadline = now + _GUARD_BUDGET_SECONDS
        remaining = deadline - now
        if remaining < _MIN_PROBE_SECONDS:
            return None  # unknown: spawning git would only be killed
        # bounded_probe_run, not subprocess.run: on Windows `run()`'s post-timeout cleanup calls an
        # unbounded communicate(), and a descendant git.exe holding the captured handles keeps the
        # pipes open — measured 10.1 s of wall time for a 2 s timeout. The guard's budget only means
        # something if the kill is bounded too.
        return _guard_probe_run([co.git, *args], timeout=remaining, cwd=co.root, env=source_git_env())

    def git(*args: str) -> int:
        result = run(list(args))
        return -1 if result is None else result.returncode

    def remote(sha: str) -> Optional[bool]:
        return _github_predates_runtime(co.repository or OFFICIAL_REPOSITORY, sha,
                                        home / "source-checks" / "release-runtime.json")
    return would_refuse(co.root, target, home, git=git, remote=remote, read=lambda args: _stdout(run(args)))


def _stdout(result: Optional[subprocess.CompletedProcess]) -> Optional[str]:
    return result.stdout if result is not None and result.returncode == 0 else None


def _commit_is_local(co: _Checkout, sha: str) -> bool:
    """Whether ``sha``'s commit is in this clone, asked without the promisor walk a lookup of a
    missing commit costs a partial clone (see ``local_presence``). Ancestry probes ask this first."""
    from hermes_cli.update_downgrade_guard import local_presence

    def read(args: list[str]) -> Optional[str]:
        return _stdout(_guard_probe_run([co.git, *args], timeout=5, cwd=co.root, env=source_git_env()))
    return not co.embedded and local_presence(read, sha, ()) != "absent"


def _hold_refused_release(result: dict, co: _Checkout, home: Path) -> None:
    """Hold an offered release `hermes update` refuses (it predates the gateway runtime these session
    stores use). Covers releases off this checkout's history too, which the ancestry-only rollback
    test cannot see. Apply only after caching the release facts: stores can gain runtime history,
    or the only ledgered profile can be removed, between checks."""
    target = result.get("targetSha")
    if result.get("updateAvailable") and target and _update_refuses(co, target, home):
        result.update(updateAvailable=False, behind=0, held="downgrade", rollback=False)


def _resolve_channel(result: dict, channel: str, co: _Checkout, *, forward_only: bool = False):
    """Resolve a release channel's target into ``result``; the SourceTarget, or None on error.

    A target with a pinned commit is final; one without names a branch to follow instead.
    """
    try:
        source_target = resolve_source_target(channel, [co.git] if not co.embedded else None, co.root,
                                              repository=co.repository or OFFICIAL_REPOSITORY,
                                              forward_only=forward_only)
    except (OSError, ValueError, subprocess.SubprocessError) as exc:
        result.update(error="release-unavailable", message=f"Could not resolve the {channel} source channel: {exc}")
        return None
    if source_target.commit:
        target = source_target.commit
        result.pop("branch", None)
        result.update(channel=channel, targetSha=target, updateAvailable=co.head != target,
                      behind=0 if co.head == target else UPDATE_AVAILABLE_NO_COUNT,
                      sourceVersion=source_target.version, buildId=source_target.build_id)
        # Forward-only pins the target to this checkout's own HEAD, newer than the release or of an
        # unknown relation to it. Always present: Desktop names the release only on an explicit
        # False and calls the checkout ahead only on True; a pin nobody proved is None.
        proven = bool(getattr(source_target, "ahead_proven", False))
        result["aheadOfRelease"] = (proven or None) if getattr(source_target, "ahead", False) else False
        # A release HEAD already contains moves the checkout back: Desktop names it a rollback,
        # not a new update. Local ancestry only; an unknown relation stays an update.
        result["rollback"] = bool(co.head and co.head != target and _commit_is_local(co, target) and _git_ok(
            ["merge-base", "--is-ancestor", target, co.head], cwd=co.root, git=co.git))
        if source_target.retired:
            result["retirement"] = {"destination": source_target.channel, "sourceOnly": True}
    return source_target


def _branch_remote(co: _Checkout, selected_branch: str) -> str:
    official_ssh = (co.repository and co.repository.lower() == OFFICIAL_REPOSITORY.lower()
                    and co.origin.lower().startswith(("git@", "ssh://")))
    # The public official repo does not require the user's SSH credentials.
    # Forks must keep their own origin, including its authentication.
    return (f"https://github.com/{OFFICIAL_REPOSITORY}.git"
            if co.embedded or (official_ssh and selected_branch != "main") else "origin")


def _heal_deleted_branch(branch_config_path: Path, desktop_config: dict) -> None:
    """Point the Desktop branch setting back at main after its branch was deleted upstream."""
    # Do not overwrite a concurrent choice made while the network probe ran.
    if _read_json(branch_config_path) == desktop_config:
        from utils import atomic_json_write
        atomic_json_write(branch_config_path, {**desktop_config, "branch": "main"})


def _unhealable_reason(co: _Checkout, branch: str) -> Optional[str]:
    """Why a branch the remote does not advertise must keep its pin; None when healing loses nothing.

    An empty ref advertisement cannot tell "merged and deleted upstream" from "never pushed":
    only a branch that was once published (remote-tracking ref or configured upstream, which
    survives ``fetch --prune``) and whose commits are all in main may be re-pinned to main.
    """
    if co.embedded:
        return None
    local = f"refs/heads/{branch}"
    if not _git_ok(["rev-parse", "--verify", "--quiet", local], cwd=co.root, git=co.git):
        return None  # Nothing in this checkout to abandon.
    if not (_git_ok(["rev-parse", "--verify", "--quiet", f"refs/remotes/origin/{branch}"], cwd=co.root, git=co.git)
            or _git_ok(["config", "--get", f"branch.{branch}.merge"], cwd=co.root, git=co.git)):
        return "never-pushed"
    for base in ("refs/remotes/origin/main", "refs/heads/main"):
        # `git cherry` also treats rebase-merged commits (same patch, new SHA) as merged.
        cherry = _git_run(["cherry", base, local], cwd=co.root, git=co.git, timeout=10)
        if cherry is not None and cherry.returncode == 0:
            return "unmerged" if any(line.startswith("+") for line in cherry.stdout.splitlines()) else None
    return "unmerged"  # Unknown merge state keeps the branch.


def _local_behind(co: _Checkout, branch: str, remote: str) -> Optional[int]:
    """How many commits HEAD is behind the branch's remote-tracking ref, from git alone.

    This answers "is there an update" without GitHub: no compare request, no read cap, no rate
    limit, so a bad minute on api.github.com can never hide an update. It is as fresh as the last
    fetch, which is the same thing the user's own `git status` reports.
    """
    if co.embedded or not _is_full_sha(co.head):
        return None
    ref = f"refs/remotes/{remote}/{branch}"
    if not _git_ok(["rev-parse", "--verify", "--quiet", ref], cwd=co.root, git=co.git):
        return None
    return _git_count(["rev-list", "--count", f"HEAD..{ref}"], cwd=co.root, git=co.git)


def _behind_count(co: _Checkout, target: str, branch: str | None = None,
                  remote: str = "origin") -> tuple[int, list[dict], str | None]:
    """``(behind, commits, reason)`` for ``target``: the count from git, the rows from GitHub.

    The two questions are answered by different sources on purpose. "Is there an update" is local
    git, which cannot be rate limited or capped. "What changed" is the compare payload, which can
    fail; when it does, the count still stands, ``reason`` names why, and the newest commits come
    from the commits feed (``_recent_commits``) so the overlay still lists real changes.
    """
    if co.head == target or (_commit_is_local(co, target) and _git_ok(
            ["merge-base", "--is-ancestor", target, co.head], cwd=co.root, git=co.git)):
        return 0, [], None
    local = _local_behind(co, branch, remote) if branch else None
    if not co.repository:
        return (local if local else UPDATE_AVAILABLE_NO_COUNT), [], (
            None if local else "repository-unresolved")
    payload = _github_compare(co.head, target, co.repository)
    ahead = (payload or {}).get("ahead_by")
    if isinstance(ahead, int) and not isinstance(ahead, bool) and ahead >= 0:
        # The remote tip knows about commits a stale fetch cannot: take the larger count.
        count = max(ahead, local or 0)
        return count, (_quiet(lambda: _commits(payload), []) if count else []), None
    # The compare failed. The local count still says whether there is an update, and the newest
    # commits come from the feed so the dialog has real rows instead of an empty list.
    fallback = _recent_commits(co.repository, branch or co.current_branch or "main")
    return (local if local else UPDATE_AVAILABLE_NO_COUNT), fallback, "compare-failed"


def _check_branch(result: dict, co: _Checkout, selected_branch: str, *,
                  heal: Optional[tuple[Path, dict]]) -> None:
    """Compare the checkout with ``selected_branch``'s remote tip, falling back to main if it was deleted."""
    result["branch"] = selected_branch
    remote = _branch_remote(co, selected_branch)
    target, missing, failure = _branch_tip(co.repository, selected_branch, co.root, co.git, remote)
    reason = _unhealable_reason(co, selected_branch) if missing and selected_branch != "main" else None
    if reason:
        detail = ("has never been pushed" if reason == "never-pushed"
                  else "is gone from the remote but has commits that are not in main")
        result.update(error="branch-local-only", localOnly=True,
                      message=f"Branch '{selected_branch}' {detail}; keeping it instead of switching to main.")
        return
    if missing and selected_branch != "main":
        result["branch"] = "main"
        if heal:
            _heal_deleted_branch(*heal)
        target, _, failure = _branch_tip(co.repository, "main", co.root, co.git, remote if co.embedded else "origin")
    if target is None:
        result.update(error="fetch-failed",
                      message=f"Could not resolve the remote branch tip: {failure}" if failure
                      else "Could not resolve the remote branch tip.")
        return
    behind, commits, reason = _behind_count(co, target, selected_branch, remote)
    result["commits"] = commits
    result.update(targetSha=target, behind=behind, updateAvailable=behind != 0)
    if reason:
        result["behindReason"] = reason


def check_for_updates(*, install_root: Path | None = None, home: Path | None = None,
                      branch: str | None = None, channel: str | None = None,
                      cache_path: Path | None = None, branch_config_path: Path | None = None,
                      force: bool = False,
                      passive: bool = False, git: str = "git") -> dict:
    """Return a presentation-ready status. Omitted branch follows the current checkout.

    Only the default (running installation) may use HERMES_REVISION. An explicit
    target must never inherit the host process's embedded revision or stamp.
    """
    from hermes_cli.config import get_project_root, require_readable_config_before_write
    from hermes_cli.steward import read_install_stamp
    from hermes_cli.update_channel import (
        channel_config_path,
        channel_record,
        install_id,
        read_channel_config,
        resolve_update_channel,
        rides_default_channel,
    )
    from hermes_cli.release_channels import validate_name

    embedded = (os.environ.get("HERMES_REVISION") or None) if install_root is None else None
    root = Path(install_root if install_root is not None else get_project_root()).resolve()
    raw_home = Path(home if home is not None else get_hermes_home())
    root_cfg_path = channel_config_path(raw_home)
    home = raw_home.resolve()
    result = {"supported": False, "hermesRoot": str(root), "behind": None, "commits": []}
    unsupported = _unsupported_reason(read_install_stamp(root), root,
                                      explicit_root=install_root is not None, embedded=embedded)
    if unsupported:
        return {**result, **unsupported}
    profile_config: dict | None = None
    if passive:
        profile_config = require_readable_config_before_write(home / "config.yaml")
        if (profile_config.get("updates") or {}).get("check") is False:
            return {**result, "reason": "disabled"}
    if profile_config is not None and home == root_cfg_path.parent.resolve():
        channel_config = profile_config
    else:
        channel_config = read_channel_config(raw_home)
    channel = resolve_update_channel(channel_config, root) if channel is None else validate_name(channel)
    forward_only = rides_default_channel(channel_record(channel_config, root), channel, root)
    git = _installed_git(git)
    desktop_config = _read_json(branch_config_path) if branch_config_path else None
    configured_branch = _configured_branch(desktop_config)
    cache_file = Path(cache_path) if cache_path is not None else home / "source-checks" / f"{install_id(root)}.json"
    now = time.time()
    # Answer from the cache BEFORE reading the checkout: the fingerprint proves the cached HEAD is
    # still this checkout's HEAD, so the probes below run only when HEAD or a ref really moved.
    # Reading the checkout first made every cached check pay for three git processes, measured
    # 8 s on a phone inside the dashboard's 15 s WebSocket dial budget, which then failed.
    request = {"root": str(root), "home": str(home), "requestedBranch": branch, "configuredBranch": configured_branch,
               "channel": channel, "embedded": embedded, "branchOverride": branch is not None,
               "channelProtocol": 4, "forwardOnly": forward_only}
    stamp = _checkout_stamp(root, embedded)
    record = None if force or stamp is None else _cached_record(cache_file, request, stamp, now)
    if record is not None:
        cached = dict(record["status"])
        if cached.get("channel"):
            _hold_refused_release(cached, _cached_checkout(root, git, embedded, record), home)
        return cached
    co = _read_checkout(root, git, embedded)
    selected_branch = branch or configured_branch or _checked_out_branch(co.current_branch, "main")
    result.update(supported=True, currentSha=co.head, currentBranch=co.current_branch)
    if channel != "main":
        result["channel"] = channel
    else:
        result["branch"] = selected_branch
    identity = {"root": str(root), "home": str(home), "head": co.head, "origin": co.origin, "branch": selected_branch,
                "channel": channel, "embedded": embedded, "branchOverride": branch is not None, "channelProtocol": 4,
                "forwardOnly": forward_only}
    result["fetchedAt"] = int(now * 1000)
    source_target = None
    if not _is_full_sha(co.head):
        result.update(error="head-unavailable", message="Could not read the installed revision.")
    elif branch is None:
        source_target = _resolve_channel(result, channel, co, forward_only=forward_only)
        if source_target is not None and not source_target.commit:
            # The record supplies a default, not permission to leave the user's branch.
            selected_branch = configured_branch or _checked_out_branch(co.current_branch, source_target.branch)
    if "error" not in result and (source_target is None or source_target.branch is not None):
        # Only a Desktop-configured branch the caller did not override is healed.
        heal = branch_config_path and not branch and configured_branch == selected_branch
        _check_branch(result, co, selected_branch,
                      heal=(branch_config_path, desktop_config) if heal else None)
    result = _keep_last_good(result, cache_file, request, stamp, now)
    _write_cache(cache_file, identity, request, stamp, now, result)
    if result.get("channel"):
        _hold_refused_release(result, co, home)
    return result


def _load_home_dotenv(home: Path) -> None:
    """Load *home*'s ``.env`` into this probe process before the credential ladder reads it.

    This entry point is the Desktop's update probe: a bare interpreter that never imports
    ``hermes_cli.main`` (whose import loads the dotenv) and inherits the Electron
    environment, which carries no ``GITHUB_TOKEN``. Without the load the check ran on the
    anonymous 60/hour quota and failed with 403s while the token sat in ``.env`` (#139087).
    A load that fails keeps the anonymous check: the probe must still report a status.
    External secret sources stay off: a slow password-manager helper must not stall a
    background update check that only needs the home ``.env``.
    """
    from hermes_cli.env_loader import load_hermes_dotenv

    try:
        load_hermes_dotenv(hermes_home=home, load_external_secrets=False)
    except Exception:
        logger.debug("home dotenv unavailable to the update probe", exc_info=True)


def main() -> None:
    # Desktop runs this by path when the install has no launcher, so no entry point applied
    # hermes_bootstrap's switch: without it, Windows looks for the bare ``git`` in the checkout
    # before PATH. Set only the switch; the bootstrap's launch work does not belong in a passive check.
    from hermes_platform.host.facts import os_family

    if os_family() == "win32":
        os.environ.setdefault("NoDefaultCurrentDirectoryInExePath", "1")
    import argparse
    import contextlib
    import sys
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--install-root", type=Path, required=True)
    parser.add_argument("--home", type=Path, required=True)
    parser.add_argument("--git", default="git")
    parser.add_argument("--branch")
    from hermes_cli.release_channels import validate_name
    parser.add_argument("--channel", type=validate_name)
    parser.add_argument("--cache-path", type=Path)
    parser.add_argument("--branch-config-path", type=Path)
    parser.add_argument("--force", action="store_true")
    parser.add_argument("--set-channel", type=validate_name,
                        help="Persist this install's channel (the Desktop selector), then report as usual.")
    args = parser.parse_args()
    with contextlib.redirect_stdout(sys.stderr):
        _load_home_dotenv(args.home)
        if args.set_channel:
            from hermes_constants import set_hermes_home_override
            from hermes_cli.update_channel import set_install_channel

            # The record belongs in the root config.yaml of --home's Hermes root, as the check reads it.
            set_hermes_home_override(args.home)
            set_install_channel(args.set_channel, args.install_root)
            args.force = True
        result = check_for_updates(**{k: v for k, v in vars(args).items() if k != "set_channel"})
    if isinstance(result, dict):
        # Older runtimes reject --set-channel; Desktop offers its selector only on this flag.
        result["channelSelectable"] = True
    print(json.dumps(result))


if __name__ == "__main__":
    main()
