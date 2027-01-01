"""Apply one review finding to one pull request's own branch.

Invoked by ``.github/workflows/stronsium-fixer.yml`` when Stronsium (a GitHub App) hands over a
finding as a ``repository_dispatch``. Three locks hold it in place:

1. the payload carries an HMAC over ``repo\\npr\\nevent\\ncomment_id\\nts`` and a timestamp; a
   mismatch, or a payload older than ``TTL_SECONDS``, stops the run before anything is read;
2. the pull request is re-read from the API, never taken from the payload: a fork, a closed pull
   request, or a head branch that is the default branch is refused;
3. the patch may only touch source files, may not delete a file, and may not touch tests, workflows
   or configuration, so no test can be removed and no threshold can be raised.

It never merges and never force-pushes: the push names the head branch it resolved from the API,
with an explicit refspec and no ``--force``.

It writes to the pull request only when it pushed: a fix that landed is news the reviewer needs, and
a run that could not produce one is a job-log and run-summary line, never a comment. The owner reads
his pull requests for review findings, so a fixer that gave up must not add to that list.

Two subcommands, so the workflow can verify before it checks anything out:
``verify``  check the signature, resolve the pull request, write the head branch for the checkout;
``fix``     ask the model for a patch, guard it, apply it, commit it, push it.
"""

from __future__ import annotations

import datetime
import hashlib
import hmac
import json
import os
import re
import subprocess
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from dataclasses import dataclass
from typing import Any

TTL_SECONDS = 600  # the Worker signs a 10-minute window; an older payload is a replay
MAX_FILES = 3
MAX_CHANGED_LINES = 300
MAX_OUTPUT_TOKENS = 1500
DEFAULT_BASE_URL = "https://openrouter.ai/api/v1"
# A git call that never answers would hold the runner until the job timeout. The push is the slowest
# one and the checkout is already on disk, so this is generous, not tight.
GIT_TIMEOUT_SECONDS = 120

# The fixer edits source. A test, a workflow and a configuration file are all things a "fix" could
# use to pass by removing the evidence instead of the bug, so none of them is ever in the patch.
DENIED_PREFIXES = ("tests/", "test/", ".github/", ".git/", "scripts/ci/", "scripts/code_health/")
DENIED_SUFFIXES = (".toml", ".cfg", ".ini", ".yaml", ".yml", ".json", ".lock")

API = "https://api.github.com"

# A red check wakes the same fixer, so the fixer needs a brake: the count is per pull request and per
# window, never per commit. A fix pushes a new commit, which gets a new head and its own red, so a
# per-commit cap would let the loop spin forever.
WORKFLOW_NAME = "Stronsium fixer"
ATTEMPT_TRAILER = "Stronsium-Fixer-Attempt:"
# The trailer is only text: anyone can copy it into a commit. The fixer's own push also writes
# this committer, so a commit counts as ours only when both agree.
FIXER_COMMITTER_EMAIL = "stronsium@users.noreply.github.com"
ATTEMPT_TRAILER_RE = re.compile(r"^Stronsium-Fixer-Attempt:\s*(\d+)\s*$", re.MULTILINE)
MAX_ATTEMPTS_PER_PR = 2
ATTEMPT_WINDOW_SECONDS = 6 * 3600


class Refusal(Exception):
    """A reason to stop, written for a person reading the pull request."""


@dataclass(frozen=True)
class Finding:
    """What the dispatch said, and what the pull request itself says about where a fix may go."""

    repo: str
    pr: int
    event: str
    comment_id: str
    body: str
    path: str
    line: int
    head_ref: str
    base_ref: str
    head_sha: str = ""
    # True when the red check is on a commit this fixer pushed for this pull request: the run must
    # undo its own patch instead of asking the model for another one on top of a broken tree.
    own_fix: bool = False


def env(name: str) -> str:
    value = os.environ.get(name, "").strip()
    if not value:
        raise Refusal(f"`{name}` is not set")
    return value


def payload() -> dict:
    """The dispatch payload, as the workflow passed it through ``toJSON``."""
    raw = os.environ.get("PAYLOAD", "").strip()
    if not raw:
        raise Refusal("PAYLOAD is empty: the workflow did not pass the dispatch payload")
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise Refusal(f"PAYLOAD is not JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise Refusal("PAYLOAD is not an object")
    return data


def canonical(data: dict) -> str:
    """The bytes both sides sign: the same order the Worker builds them in."""
    return "\n".join(
        [
            str(data.get("repo", "")),
            str(data.get("pr", "")),
            str(data.get("event", "")),
            str(data.get("comment_id") or ""),
            str(data.get("ts", "")),
        ]
    )


def verify_signature(data: dict) -> None:
    """Refuse a payload that is not the one the Worker signed, or one that is too old to replay."""
    secret = env("STRONSIUM_DISPATCH_SECRET")
    signature = str(data.get("sig", ""))
    expected = hmac.new(secret.encode(), canonical(data).encode(), hashlib.sha256).hexdigest()
    if not signature or not hmac.compare_digest(signature, expected):
        raise Refusal("the dispatch signature does not match this payload")
    try:
        sent = int(data.get("ts", 0))
    except (TypeError, ValueError) as exc:
        raise Refusal("the dispatch timestamp is not a number") from exc
    age = int(time.time()) - sent
    if age > TTL_SECONDS or age < -60:
        raise Refusal(f"the dispatch is {age}s old, outside the {TTL_SECONDS}s window")


def api(path: str, token: str, method: str = "GET", body: dict | None = None) -> dict:
    """One REST call. A failure is a refusal with the status, never a silent empty answer."""
    request = urllib.request.Request(
        API + path,
        method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
            "User-Agent": "stronsium-fixer",
            "Content-Type": "application/json",
        },
    )
    try:
        with urllib.request.urlopen(request, timeout=30) as response:
            raw = response.read()
    except urllib.error.HTTPError as exc:
        detail = exc.read()[:200].decode("utf-8", "replace")
        raise Refusal(f"{method} {path} answered {exc.code}: {detail}") from exc
    except urllib.error.URLError as exc:
        raise Refusal(f"{method} {path} could not be reached: {exc.reason}") from exc
    if not raw:
        return {}
    try:
        return json.loads(raw)
    except json.JSONDecodeError as exc:
        raise Refusal(f"{method} {path} answered something that is not JSON") from exc


def resolve(data: dict, token: str) -> Finding:
    """Re-read the pull request from the API. The payload is only allowed to name it."""
    repo = str(data.get("repo", ""))
    if repo != os.environ.get("GITHUB_REPOSITORY", ""):
        raise Refusal(f"the payload names {repo!r}, this run is {os.environ.get('GITHUB_REPOSITORY')!r}")
    try:
        pr_number = int(data.get("pr", 0))
    except (TypeError, ValueError) as exc:
        raise Refusal("the payload names no pull request") from exc
    pull = api(f"/repos/{repo}/pulls/{pr_number}", token)
    if pull.get("state") != "open":
        raise Refusal(f"#{pr_number} is {pull.get('state')}, not open")
    if pull.get("draft"):
        raise Refusal(f"#{pr_number} is a draft")
    head = pull.get("head") or {}
    base = pull.get("base") or {}
    head_repo = str((head.get("repo") or {}).get("full_name", ""))
    if head_repo.lower() != repo.lower():
        raise Refusal(f"#{pr_number} comes from a fork ({head_repo or 'unknown'}), so its branch is not ours to push")
    head_ref = str(head.get("ref", ""))
    default = str((api(f"/repos/{repo}", token)).get("default_branch", ""))
    if not head_ref or head_ref in {default, "main", "master"}:
        raise Refusal(f"#{pr_number} is based on {head_ref!r}, which is never a branch a fixer may push")
    body, path, line = finding_text(repo, pr_number, str(data.get("event", "")), str(data.get("comment_id") or ""), token)
    return Finding(repo, pr_number, str(data.get("event", "")), str(data.get("comment_id") or ""), body, path, line, head_ref, str(base.get("ref", "")))


def finding_text(repo: str, pr_number: int, event: str, comment_id: str, token: str) -> tuple[str, str, int]:
    """The comment the dispatch was about: its text, and the file it was attached to when it had one."""
    if not comment_id:
        raise Refusal("the payload names no comment")
    if event == "pull_request_review":
        review = api(f"/repos/{repo}/pulls/{pr_number}/reviews/{comment_id}", token)
        return str(review.get("body") or ""), "", 0
    if event == "pull_request_review_comment":
        comment = api(f"/repos/{repo}/pulls/comments/{comment_id}", token)
        return str(comment.get("body") or ""), str(comment.get("path") or ""), int(comment.get("line") or comment.get("original_line") or 0)
    if event == "issue_comment":
        comment = api(f"/repos/{repo}/issues/comments/{comment_id}", token)
        return str(comment.get("body") or ""), "", 0
    raise Refusal(f"event {event!r} is not a finding")


def run_payload() -> dict:
    """The ``workflow_run`` that woke this job, as the workflow passed it through ``toJSON``."""
    raw = os.environ.get("RUN_JSON", "").strip()
    if not raw:
        raise Refusal("RUN_JSON is empty: the workflow did not pass the run that failed")
    try:
        data = json.loads(raw)
    except json.JSONDecodeError as exc:
        raise Refusal(f"RUN_JSON is not JSON: {exc}") from exc
    if not isinstance(data, dict):
        raise Refusal("RUN_JSON is not an object")
    return data


def attempts_used(repo: str, pr_number: int, token: str) -> int:
    """How many times the fixer has already pushed to this pull request, inside the window."""
    commits = api(f"/repos/{repo}/pulls/{pr_number}/commits?per_page=100", token)
    if not isinstance(commits, list):
        return 0
    cutoff = time.time() - ATTEMPT_WINDOW_SECONDS
    used = 0
    for commit in commits:
        inner = commit.get("commit") or {}
        if ATTEMPT_TRAILER not in str(inner.get("message") or ""):
            continue
        stamp = str((inner.get("committer") or {}).get("date") or "")
        try:
            when = datetime.datetime.fromisoformat(stamp).timestamp()
        except ValueError:
            used += 1
            continue
        if when >= cutoff:
            used += 1
    return used


def failing_checks(repo: str, head_sha: str, token: str) -> str:
    """The red checks on this commit, written as the finding the model gets."""
    answer = api(f"/repos/{repo}/commits/{head_sha}/check-runs?per_page=100", token)
    lines: list[str] = []
    for run in answer.get("check_runs") or []:
        if str(run.get("conclusion") or "") != "failure":
            continue
        output = run.get("output") or {}
        title = str(output.get("title") or "").strip()
        summary = str(output.get("summary") or "").strip()[:600]
        lines.append(f"Check merah: {run.get('name')}" + (f" ({title})" if title else ""))
        if summary:
            lines.append(summary)
    if not lines:
        raise Refusal("no failing check on this commit any more, so there is nothing to fix")
    return "\n".join(lines)


def resolve_from_run(run: dict, token: str) -> Finding:
    """A red check instead of a comment: the same pull request re-read, the same branch rules."""
    if str(run.get("conclusion") or "") != "failure":
        raise Refusal(f"the run concluded {run.get('conclusion')!r}, not a failure")
    if str(run.get("event") or "") != "pull_request":
        raise Refusal(f"the run was a {run.get('event')!r} run, not a pull request")
    if str(run.get("name") or "") == WORKFLOW_NAME:
        raise Refusal("this run is the fixer itself, so fixing it here would be a loop")
    repo = str((run.get("repository") or {}).get("full_name", ""))
    if repo != os.environ.get("GITHUB_REPOSITORY", ""):
        raise Refusal(f"the run names {repo!r}, this run is {os.environ.get('GITHUB_REPOSITORY')!r}")
    # ``pull_requests`` is empty on some same-repository runs, so the branch is the fallback rather
    # than the exception: without it a red check on an ordinary pull request would never be picked up.
    pr_number = 0
    for entry in run.get("pull_requests") or []:
        try:
            pr_number = int(entry.get("number") or 0)
        except (TypeError, ValueError, AttributeError):
            pr_number = 0
        if pr_number:
            break
    if not pr_number:
        branch = urllib.parse.quote(str(run.get("head_branch") or ""), safe="")
        owner = repo.split("/")[0]
        found = api(f"/repos/{repo}/pulls?state=open&head={owner}:{branch}", token)
        if isinstance(found, list) and found:
            pr_number = int(found[0].get("number") or 0)
    if not pr_number:
        raise Refusal("the run names no pull request")
    pull = api(f"/repos/{repo}/pulls/{pr_number}", token)
    if pull.get("state") != "open":
        raise Refusal(f"#{pr_number} is {pull.get('state')}, not open")
    if pull.get("draft"):
        raise Refusal(f"#{pr_number} is a draft")
    head = pull.get("head") or {}
    base = pull.get("base") or {}
    head_repo = str((head.get("repo") or {}).get("full_name", ""))
    if head_repo.lower() != repo.lower():
        raise Refusal(f"#{pr_number} comes from a fork ({head_repo or 'unknown'}), so its branch is not ours to push")
    head_ref = str(head.get("ref", ""))
    default = str((api(f"/repos/{repo}", token)).get("default_branch", ""))
    if not head_ref or head_ref in {default, "main", "master"}:
        raise Refusal(f"#{pr_number} is based on {head_ref!r}, which is never a branch a fixer may push")
    head_sha = str(run.get("head_sha") or "")
    if head_sha and str(head.get("sha") or "") != head_sha:
        raise Refusal("the run is not about the current head, so that red may already be gone")
    # Ours before the budget: a second attempt that went red is not another attempt, it is a patch
    # to take back, and the attempt cap must not stop the fixer from cleaning up after itself.
    own = is_own_fix(repo, pr_number, head_sha, token)
    if not own:
        used = attempts_used(repo, pr_number, token)
        if used >= MAX_ATTEMPTS_PER_PR:
            raise Refusal(f"already {used} automatic fixes on #{pr_number} in the last {ATTEMPT_WINDOW_SECONDS // 3600}h")
    body = failing_checks(repo, head_sha, token)
    target = pick_target(repo, pr_number, body, token)
    if not target:
        body = f"{body}\n\nChanged source files, as patches:\n{changed_context(repo, pr_number, token)}"
    return Finding(repo, pr_number, "workflow_run", "", body, target, 0, head_ref, str(base.get("ref", "")),
                   head_sha, own)


def is_own_fix(repo: str, pr_number: int, head_sha: str, token: str) -> bool:
    """Whether *head_sha* is a commit this fixer pushed for *pr_number*.

    The trailer is written by the fixer itself, so a commit carrying it for this pull request is one
    of its own attempts. Anything else — the author's own commit, another bot's — is not ours to
    revert, and the fixer leaves it alone.
    """
    if not head_sha:
        return False
    commit = api(f"/repos/{repo}/commits/{head_sha}", token)
    inner = commit.get("commit") or {}
    message = str(inner.get("message") or "")
    attempts = {match.group(1) for match in ATTEMPT_TRAILER_RE.finditer(message)}
    if str(pr_number) not in attempts:
        return False
    # The trailer names the pull request; the committer says who wrote the commit. A copied trailer,
    # or the author's own commit on the same branch, must never be reverted by this fixer.
    committer = inner.get("committer") or {}
    return str(committer.get("email") or "").strip().lower() == FIXER_COMMITTER_EMAIL


def revert_own_fix(finding: Finding) -> str:
    """Undo a patch that turned the pull request red: a branch is never left worse than we found it."""
    head = git("rev-parse", "HEAD").strip()
    if head != finding.head_sha:
        raise Refusal("the head moved since the red check, so the revert is not ours to make")
    git("-c", "user.name=stronsium[bot]", "-c", f"user.email={FIXER_COMMITTER_EMAIL}",
        "revert", "--no-edit", finding.head_sha)
    reverted = git("rev-parse", "HEAD").strip()
    git("push", "origin", f"HEAD:refs/heads/{finding.head_ref}")
    return reverted


def revert_note(finding: Finding) -> str:
    """The one line the pull request gets when the fixer took its own patch back."""
    return (f"Fixer mengembalikan commit `{finding.head_sha[:9]}`: check-nya merah setelah patch itu, "
            "jadi branch kembali ke keadaan sebelum patch.\n\n"
            "Yang perlu: penulis PR menangani temuannya sendiri.")


def allowed_path(path: str, target: str) -> bool:
    """A path the fixer may write: source only, and only the file the comment was about."""
    clean = path.strip()
    if not clean or clean.startswith("/") or ".." in clean.split("/"):
        return False
    if target and clean != target:
        return False
    if clean.startswith(DENIED_PREFIXES) or clean.lower().endswith(DENIED_SUFFIXES):
        return False
    return True


def extract_diff(text: str) -> str:
    """The unified diff in the model's answer, with any fence and any prose around it removed."""
    fenced = re.search(r"```(?:diff|patch)?\s*\n(.*?)```", text, re.DOTALL)
    diff = fenced.group(1) if fenced else text
    start = diff.find("diff --git ")
    if start < 0:
        raise Refusal("the model answered without a unified diff")
    return diff[start:].rstrip() + "\n"


def is_source(path: str) -> bool:
    """A file the fixer is allowed to change, by the same rules the patch is checked against."""
    return allowed_path(path, "") and not path.startswith(DENIED_PREFIXES) and not path.endswith(DENIED_SUFFIXES)


def pick_target(repo: str, pr_number: int, body: str, token: str) -> str:
    """The file a red check is about: the one its text names, or the pull request's only source file.

    Without a target the prompt carries no file content, the model answers from a check summary
    alone, and the patch has nothing to apply against.
    """
    files = api(f"/repos/{repo}/pulls/{pr_number}/files?per_page=100", token)
    paths = [str(entry.get("filename") or "") for entry in files if isinstance(entry, dict)]
    named = [path for path in paths if path and path in body]
    if len(named) == 1:
        return named[0]
    sources = [path for path in paths if path and is_source(path)]
    return sources[0] if len(sources) == 1 else ""


def changed_context(repo: str, pr_number: int, token: str) -> str:
    """The patches of the source files this pull request changes, for a red with no single file."""
    files = api(f"/repos/{repo}/pulls/{pr_number}/files?per_page=100", token)
    blocks = []
    for entry in files[:MAX_FILES * 2]:
        if not isinstance(entry, dict):
            continue
        path = str(entry.get("filename") or "")
        patch = str(entry.get("patch") or "")
        if not path or not patch or not is_source(path):
            continue
        blocks.append(f"--- {path} ---\n{patch[:4000]}")
        if len(blocks) >= MAX_FILES:
            break
    return "\n\n".join(blocks)


def guard(diff: str, target: str) -> None:
    """Refuse a patch that reaches outside the one file, deletes something, or touches a lock."""
    files = re.findall(r"^diff --git a/(.+?) b/(.+)$", diff, re.MULTILINE)
    if not files:
        raise Refusal("the patch names no file")
    paths = {b for _a, b in files}
    if len(paths) > MAX_FILES:
        raise Refusal(f"the patch touches {len(paths)} files, more than the {MAX_FILES} allowed")
    for path in paths:
        if not allowed_path(path, target):
            raise Refusal(f"the patch touches `{path}`, which a fix may not change")
    if re.search(r"^(deleted file mode|old mode|new mode)", diff, re.MULTILINE):
        raise Refusal("the patch deletes a file or changes a mode")
    if re.search(r"^--- /dev/null$", diff, re.MULTILINE):
        raise Refusal("the patch creates a new file")
    removed = sum(1 for line in diff.splitlines() if line.startswith("-") and not line.startswith("---"))
    added = sum(1 for line in diff.splitlines() if line.startswith("+") and not line.startswith("+++"))
    if removed + added > MAX_CHANGED_LINES:
        raise Refusal(f"the patch changes {removed + added} lines, more than the {MAX_CHANGED_LINES} allowed")


def prompt_for(finding: Finding) -> str:
    """One finding, the file it points at, and the rules the answer has to respect."""
    file_text = ""
    if finding.path:
        try:
            file_text = open(finding.path, encoding="utf-8-sig", errors="replace").read()[:60000]
        except OSError as exc:
            raise Refusal(f"cannot read `{finding.path}`: {exc}") from exc
    where = f"{finding.path}:{finding.line}" if finding.path else "(the pull request as a whole)"
    return "\n".join(
        [
            "You are fixing one code review finding in a pull request.",
            f"Finding ({where}):",
            finding.body.strip()[:4000],
            "",
            "Rules: return ONLY a unified diff (git diff format) against the current file content below.",
            "Change the smallest thing that answers the finding. Do not delete or weaken tests.",
            "Do not touch workflows, configuration, lockfiles or thresholds. Do not add files.",
            "If the finding is a question or needs a human decision, return no diff at all.",
            "",
            f"Current content of {finding.path or '(no single file)'}:",
            "```",
            file_text,
            "```",
        ]
    )


def ask_model(prompt: str) -> str:
    """One chat completion against an OpenAI-compatible endpoint. The key is the only secret."""
    key = env("FIXER_API_KEY")
    # A repo variable that does not exist renders as an empty string, not as absent: reading it with
    # a default is not enough, because the default only applies when the name is missing. An empty
    # value took the base URL to "" and the request to "/chat/completions" (ValueError: unknown url
    # type), which is how the first run after the key was installed died.
    # A repo variable can carry the whitespace an editor left behind, so strip before the scheme
    # check: a correct URL with a trailing newline is not a wrong address.
    base = (os.environ.get("FIXER_BASE_URL", "").strip() or DEFAULT_BASE_URL).rstrip("/")
    if not base.startswith("https://"):
        raise Refusal("the model endpoint address is not a valid https URL")
    model = env("FIXER_MODEL")
    request = urllib.request.Request(
        base + "/chat/completions",
        method="POST",
        data=json.dumps(
            {
                "model": model,
                "temperature": 0,
                "max_tokens": MAX_OUTPUT_TOKENS,
                "messages": [
                    {"role": "system", "content": "You are a precise, conservative code fixer. You answer with a unified diff or with nothing."},
                    {"role": "user", "content": prompt},
                ],
            }
        ).encode(),
        headers={"Authorization": f"Bearer {key}", "Content-Type": "application/json", "User-Agent": "stronsium-fixer"},
    )
    try:
        with urllib.request.urlopen(request, timeout=120) as response:
            data = json.loads(response.read())
    except urllib.error.HTTPError as exc:
        raise Refusal(f"the model endpoint answered {exc.code}: {exc.read()[:200].decode('utf-8', 'replace')}") from exc
    except urllib.error.URLError as exc:
        raise Refusal(f"the model endpoint could not be reached: {exc.reason}") from exc
    except json.JSONDecodeError as exc:
        raise Refusal("the model endpoint answered something that is not JSON") from exc
    try:
        return str(data["choices"][0]["message"]["content"] or "")
    except (KeyError, IndexError, TypeError) as exc:
        raise Refusal("the model endpoint answered without a message") from exc


def run_git(args: list[str], stdin: str | None = None) -> subprocess.CompletedProcess:
    """One git command, with a timeout: a git that never answers must not hold the runner."""
    try:
        return subprocess.run(
            ["git", *args],
            input=stdin,
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=GIT_TIMEOUT_SECONDS,
            check=False,
        )
    except subprocess.TimeoutExpired as exc:
        raise Refusal(f"git {args[0]} did not finish within {GIT_TIMEOUT_SECONDS}s") from exc


def git(*args: str) -> str:
    """Run git in the pull request checkout. A failure is a refusal carrying git's own words."""
    result = run_git(list(args))
    if result.returncode != 0:
        raise Refusal(f"git {args[0]} failed: {(result.stderr or result.stdout).strip()[:300]}")
    return result.stdout


def apply_and_push(finding: Finding, diff: str) -> str:
    """Check the patch against the tree, apply it, commit it, and push that one branch."""
    probe = run_git(["apply", "--check", "-"], stdin=diff)
    if probe.returncode != 0:
        raise Refusal(f"the patch does not apply: {probe.stderr.strip()[:300]}")
    applied = run_git(["apply", "-"], stdin=diff)
    if applied.returncode != 0:
        raise Refusal(f"the patch was refused by git: {applied.stderr.strip()[:300]}")
    changed = git("diff", "--name-only").split()
    guard(diff, finding.path)  # the same rules again, against what git actually staged
    git("add", "--", *changed)
    git("-c", "user.name=stronsium[bot]", "-c", f"user.email={FIXER_COMMITTER_EMAIL}", "commit", "-m", f"fix: address the finding in #{finding.pr}\n\nStronsium fixer: {finding.body.splitlines()[0][:200] if finding.body else '(no text)'}\n\n{ATTEMPT_TRAILER} {finding.pr}")
    head = git("rev-parse", "HEAD").strip()
    git("push", "origin", f"HEAD:refs/heads/{finding.head_ref}")
    return head


# What the run summary says when the fixer stops. The owner reads the summary in business Indonesian
# and does not want raw variable names there, so the technical cause stays in the job log and the
# summary carries one verdict line plus who has to act. Rules he gave for his written notes: verdict
# first, no jargon, no vague sign-off, name the actor.
PLAIN_REASONS = (
    ("FIXER_API_KEY", "kunci model belum ada di repo", "pemilik repo memasang kunci model di Settings, Secrets and variables, Actions"),
    ("FIXER_MODEL", "nama model belum diatur di repo", "pemilik repo mengisi nama model di Settings, Secrets and variables, Actions"),
    ("not a valid https url", "alamat penyedia model salah", "pemilik repo membetulkan alamat penyedia model di variabel repo"),
    ("model endpoint answered 40", "kunci model ditolak penyedia model", "pemilik repo memeriksa kunci model di penyedia model"),
    ("model endpoint answered 5", "penyedia model sedang bermasalah", "tidak ada yang perlu dilakukan, jalankan lagi nanti"),
    ("model endpoint could not be reached", "penyedia model tidak bisa dihubungi", "tidak ada yang perlu dilakukan, jalankan lagi nanti"),
    ("signature", "permintaan ini tidak sah", "tidak ada yang perlu dilakukan"),
    ("closed", "pull request ini sudah ditutup", "tidak ada yang perlu dilakukan"),
    ("draft", "pull request ini masih draf", "penulis PR menandainya siap direview"),
    ("fork", "pull request ini datang dari fork", "tidak ada yang perlu dilakukan"),
    ("does not apply", "usulan perbaikan tidak cocok dengan kode saat ini", "penulis PR membetulkannya sendiri"),
    ("refused by git", "usulan perbaikan tidak cocok dengan kode saat ini", "penulis PR membetulkannya sendiri"),
    ("push failed", "perbaikan sudah dibuat tapi gagal dikirim ke GitHub", "pemilik repo memeriksa izin tulis workflow"),
    ("unified diff", "model tidak memberi perbaikan yang bisa dipakai", "penulis PR mencoba lagi dengan catatan review yang lebih spesifik"),
    ("names no file", "model tidak menyebut berkas mana yang harus diubah", "penulis PR membetulkannya sendiri"),
    ("creates a new file", "perbaikannya membuat berkas baru", "penulis PR membetulkannya sendiri"),
    ("may not change", "perbaikannya menyentuh berkas yang tidak boleh diubah", "penulis PR membetulkannya sendiri"),
    ("more than the", "perbaikannya terlalu besar untuk diperbaiki otomatis", "penulis PR membetulkannya sendiri"),
    ("automatic fixes on", "perbaikan otomatis sudah dua kali mencoba di pull request ini", "penulis PR melanjutkan sendiri"),
    ("no failing check", "check yang memicunya sudah tidak merah", "tidak ada yang perlu dilakukan"),
)


def plain_reason(reason: str) -> tuple[str, str]:
    """(what happened, who does what next) for one refusal, without a raw variable name."""
    for needle, what, who in PLAIN_REASONS:
        if needle.lower() in reason.lower():
            return what, who
    return "perbaikan otomatis berhenti", "lihat log pekerjaan untuk sebabnya"


def refusal_body(reason: str) -> str:
    """One verdict line, then the named actor: the shape he asked for on his pull requests."""
    what, who = plain_reason(reason)
    verdict = f"Fixer berhenti: {what}. Tidak ada yang diubah."
    return verdict if who == "tidak ada yang perlu dilakukan" else f"{verdict}\n\nYang perlu: {who}."


def comment(finding: Finding, body: str, token: str) -> None:
    """Say the one thing a reviewer has to know: the fixer pushed a patch and took it back.

    Only a revert is commented. A run that could not produce a patch is a job-log line (see
    ``summary``), because a comment for every failed attempt buried the findings it was meant to
    surface.
    """
    try:
        api(f"/repos/{finding.repo}/issues/{finding.pr}/comments", token, "POST", {"body": body})
    except Refusal as exc:
        print(f"::warning::could not comment on #{finding.pr}: {exc}")


def summary(finding: Finding, body: str) -> None:
    """Say why the fixer stopped in the run, not on the pull request.

    A refusal is a fact about this run, not a review finding: the pull request is where findings and
    fixes belong, and a comment every time the model produced no usable patch buried the real ones.
    The job log and the run summary carry it, and both are what a person opens when a fix was
    expected and did not arrive.
    """
    line = f"#{finding.pr}: {body}".replace("\n", " ")
    path = os.environ.get("GITHUB_STEP_SUMMARY")
    if path:
        with open(path, "a", encoding="utf-8") as handle:
            handle.write(f"- {line}\n")
    print(f"refused #{finding.pr}: {body}")


def should_run(event_name: str, run: dict[str, Any] | None) -> tuple[bool, str]:
    """Whether this event carries a finding at all.

    A ``repository_dispatch`` is the App naming a pull request, so it is always a finding. A
    ``workflow_run`` is CI finishing, and CI finishes for every push, green or red: only a red run
    on a pull request is a finding. Everything else is skipped with its reason, so a green main
    never turns into a failed fixer run.
    """
    if event_name == "repository_dispatch":
        return True, "the App named a pull request"

    if event_name != "workflow_run":
        return False, f"{event_name or 'no event'} carries no finding"

    run = run or {}
    event = str(run.get("event") or "unknown")

    if event != "pull_request":
        return False, f"the run is a {event} run, not a pull request"

    conclusion = str(run.get("conclusion") or "unknown")

    if conclusion != "failure":
        return False, f"the run concluded {conclusion}, not a failure"

    return True, "a pull request's CI run failed"


def main(argv: list[str]) -> int:
    if len(argv) < 2 or argv[1] not in {"verify", "fix"}:
        print("usage: stronsium_fixer.py verify|fix", file=sys.stderr)
        return 2
    token = env("GITHUB_TOKEN")
    event_name = os.environ.get("EVENT_NAME", "").strip()
    proceed, why = should_run(event_name, run_payload() if event_name == "workflow_run" else None)
    if not proceed:
        print(f"nothing to fix: {why}")
        return 0
    if event_name == "workflow_run":
        finding = resolve_from_run(run_payload(), token)
    else:
        data = payload()
        verify_signature(data)
        finding = resolve(data, token)
    if argv[1] == "verify":
        print(f"verified #{finding.pr} head={finding.head_ref} from {finding.event}")
        # GITHUB_OUTPUT is a file the runner reads: append one line, encoded explicitly, so the
        # bytes do not depend on the runner's locale (and no BOM is written into the output file).
        fd = os.open(os.environ.get("GITHUB_OUTPUT", os.devnull), os.O_WRONLY | os.O_APPEND | os.O_CREAT, 0o644)
        try:
            os.write(fd, f"head_ref={finding.head_ref}\n".encode())
        finally:
            os.close(fd)
        return 0
    try:
        if finding.own_fix:
            reverted = revert_own_fix(finding)
            comment(finding, revert_note(finding), token)
            print(f"reverted {reverted} on {finding.head_ref}: its checks went red after the fix")
            return 0
        diff = extract_diff(ask_model(prompt_for(finding)))
        guard(diff, finding.path)
        head = apply_and_push(finding, diff)
    except Refusal as exc:
        if "no failing check" in str(exc):
            print(f"nothing to fix: {exc}")
            return 0
        summary(finding, refusal_body(str(exc)))
        print(f"::error::stronsium fixer refused: {exc}")
        return 1
    print(f"pushed {head} to {finding.head_ref}")
    return 0


if __name__ == "__main__":
    try:
        raise SystemExit(main(sys.argv))
    except Refusal as exc:
        print(f"::error::stronsium fixer: {exc}", file=sys.stderr)
        raise SystemExit(1) from exc
