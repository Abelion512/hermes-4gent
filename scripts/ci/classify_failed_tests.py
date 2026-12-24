#!/usr/bin/env python3
"""Classify the failing tests of one CI run as inherited (red on pure upstream)
or fork-caused (red only on the fork).

Why this exists
---------------
Every red run on the fork mixes two kinds of failures: tests that are already
broken in the upstream checkout the fork is built on, and tests the fork's own
patches broke. Reading a run by hand cannot tell them apart, and the same
question comes back on every push.

What it does
------------
1. Reads the failing test IDs out of one failed run's job logs (GitHub Actions
   API, token from GH_TOKEN/GITHUB_TOKEN), or from --tests-file.
2. Checks both checkouts really are the commits they claim to be.
3. Runs each of those test IDs twice with the same interpreter settings and the
   same pytest arguments: once in the fork checkout, once in a checkout of the
   pinned upstream SHA.
4. Compares the two outcomes per test ID and prints a table plus a JSON summary.

Classification
--------------
inherited        red in both checkouts
fork_caused      red on the fork, green upstream
not_reproduced   green on the fork here (so the CI failure was load, timing or
                 environment, not this code)
fork_only        the test does not exist in the upstream checkout
unknown          could not run (timeout, collection error, missing interpreter)

The comparison is only meaningful when both checkouts are the same repository
at the same pinned base, so the script verifies both HEADs, reports the
upstream SHA, the head SHA and whether GitHub says the upstream SHA is an
ancestor of the head.

Usage
-----
    scripts/ci/classify_failed_tests.py --run-id 51462317487 \
        --upstream-sha b15b1618534a3ae6ae334320a86e7e1141fc865e \
        --fork-tree /path/to/fork --upstream-tree /path/to/upstream-checkout

    # offline: a file with one test ID per line
    scripts/ci/classify_failed_tests.py --tests-file /tmp/failing.txt \
        --upstream-sha <sha> --fork-tree . --upstream-tree ../upstream

Exit status: 0 when every failure was classified (whatever the mix), 1 when at
least one test could not be classified, 2 on a usage, input or validation error
(including a checkout that is not at the SHA it is supposed to be, a run that
has not finished, or an upstream SHA that is not an ancestor of the head).
"""

from __future__ import annotations

import argparse
import json
import os
import re
import shlex
import signal
import subprocess
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request

API = "https://api.github.com"
DEFAULT_REPO = "Abelion512/hermes-4gent"
# The shards in .github/workflows/tests.yml run pytest with this deselection
# expression (justfile: `test-shards`), and the runner passes it on the command
# line, so it is part of the environment a failing test was seen in. Mirroring
# it here keeps a test that only fails because of those argv entries
# (test_relaunch) reproducing. tests/ci/test_classify_failed_tests.py asserts it
# still matches the justfile, so the two cannot drift.
DEFAULT_PYTEST_ARGS = ["-m", "not integration and not live and not timing"]

# Ambient state that must not reach a test child: it would let the upstream run
# import fork code (PYTHONPATH), change collection (PYTEST_ADDOPTS), pick a
# different interpreter (VIRTUAL_ENV, PYTHONHOME, CONDA_PREFIX) or reach the
# real ~/.hermes (HERMES_HOME, set per run instead). Same spirit as
# scripts/ci/lint_baseline.py's _TY_ENV_STRIP.
_ENV_STRIP = frozenset(
    {
        "VIRTUAL_ENV",
        "PYTHONPATH",
        "PYTHONHOME",
        "PYTHONSTARTUP",
        "PYTHONUSERBASE",
        "CONDA_PREFIX",
        "PYTEST_ADDOPTS",
        "PYTEST_PLUGINS",
        "HERMES_PYTHON",
        "HERMES_HOME",
        "HERMES_RUNTIME_DIR",
    }
)
# Provider credentials are blanked, not stripped: a missing variable and an
# empty one are not the same thing to code that reads os.environ directly.
_PROVIDER_KEYS = (
    "OPENROUTER_API_KEY",
    "OPENAI_API_KEY",
    "NOUS_API_KEY",
    "ANTHROPIC_API_KEY",
    "GOOGLE_API_KEY",
    "GEMINI_API_KEY",
    "MISTRAL_API_KEY",
    "GROQ_API_KEY",
    "DEEPSEEK_API_KEY",
    "XAI_API_KEY",
    "TOGETHER_API_KEY",
    "FIREWORKS_API_KEY",
    "FAL_KEY",
    "HF_TOKEN",
    "AZURE_OPENAI_API_KEY",
)
_CODE_SUFFIXES = (".py", ".js", ".jsx", ".mjs", ".cjs", ".ts", ".tsx")
_TIMESTAMP = re.compile(r"^\S*Z\s+")
_KINDS = ("FAILED", "ERROR")


def _split_result_line(line: str) -> tuple[str, str, str] | None:
    """Split one pytest result line into (kind, node_id, message).

    The node ID is scanned, not matched: a parametrized ID can contain spaces,
    ``]`` and even `` - `` inside its brackets, so the message separator is the
    first `` - `` that sits outside brackets.
    """
    for kind in _KINDS:
        start = line.find(kind)
        if start < 0:
            continue
        if start and not line[start - 1].isspace():
            continue
        rest = line[start + len(kind) :]
        if not rest[:1].isspace():
            continue
        rest = rest.lstrip()
        depth = 0
        node_end = None
        index = 0
        while index < len(rest):
            char = rest[index]
            if char in "([{":
                depth += 1
            elif char in ")]}":
                depth = max(0, depth - 1)
            elif depth == 0 and rest.startswith(" - ", index):
                node_end = index
                break
            index += 1
        node = rest if node_end is None else rest[:node_end]
        message = "" if node_end is None else rest[node_end + 3 :].strip()
        node = node.strip()
        if "::" not in node:
            continue
        path = node.split("::", 1)[0]
        if not path.endswith(_CODE_SUFFIXES):
            continue
        return kind, node, message[:400]
    return None


def parse_failed_tests(log_text: str) -> dict[str, dict]:
    """Pull {node_id: {"kind": ..., "message": ...}} out of one job log.

    Only lines that name a test node with a code-file path count, so
    application log lines that happen to start with ERROR are ignored.
    """
    found: dict[str, dict] = {}
    for raw in log_text.splitlines():
        line = _TIMESTAMP.sub("", raw.strip())
        split = _split_result_line(line)
        if split is None:
            continue
        kind, node, message = split
        previous = found.get(node)
        # A teardown ERROR after a FAILED for the same node belongs to that
        # failure: keep the FAILED row and its message.
        if previous and previous["kind"] == "FAILED":
            continue
        found[node] = {"kind": kind, "message": message}
    return found


class _SameOriginRedirect(urllib.request.HTTPRedirectHandler):
    """Follow a redirect without carrying the token across origins.

    Job logs answer with a 302 to a signed blob URL on another host; sending
    the GitHub token there makes the blob store reject the request (401). The
    origin is scheme + host + port, so a downgrade or a port change also drops
    the credential.
    """

    @staticmethod
    def _origin(url: str) -> tuple[str, str, int | None]:
        parts = urllib.parse.urlsplit(url)
        port = parts.port or {"http": 80, "https": 443}.get(parts.scheme)
        return parts.scheme, (parts.hostname or "").lower(), port

    def redirect_request(self, req, fp, code, msg, headers, newurl):
        new = super().redirect_request(req, fp, code, msg, headers, newurl)
        if new is not None and self._origin(newurl) != self._origin(req.full_url):
            new.remove_header("Authorization")
            new.headers.pop("Authorization", None)
        return new


_OPENER = urllib.request.build_opener(_SameOriginRedirect)
_API_ERRORS = (urllib.error.HTTPError, urllib.error.URLError, OSError, ValueError)


class ApiError(RuntimeError):
    """A GitHub API call that could not be completed."""


class CacheError(RuntimeError):
    """The --cache file exists but cannot be read."""


def _request(path: str, token: str | None) -> urllib.request.Request:
    return urllib.request.Request(
        f"{API}{path}",
        headers={
            "Accept": "application/vnd.github+json",
            "User-Agent": "hermes-classify-failed-tests",
            **({"Authorization": f"Bearer {token}"} if token else {}),
        },
    )


def _api(path: str, token: str | None) -> dict:
    try:
        with _OPENER.open(_request(path, token), timeout=60) as response:
            return json.loads(response.read().decode("utf-8"))
    except _API_ERRORS as exc:
        raise ApiError(f"{path}: {exc}") from exc


def _api_text(path: str, token: str | None) -> str:
    try:
        with _OPENER.open(_request(path, token), timeout=120) as response:
            return response.read().decode("utf-8", "replace")
    except _API_ERRORS as exc:
        raise ApiError(f"{path}: {exc}") from exc


def run_details(repo: str, run_id: str, token: str | None) -> dict:
    return _api(f"/repos/{repo}/actions/runs/{run_id}", token)


def failing_jobs(repo: str, run_id: str, token: str | None) -> list[dict]:
    jobs: list[dict] = []
    page = 1
    while True:
        payload = _api(
            f"/repos/{repo}/actions/runs/{run_id}/jobs?per_page=100&page={page}", token
        )
        batch = payload.get("jobs", [])
        jobs.extend(batch)
        if len(batch) < 100:
            return jobs
        page += 1


def collect_from_run(
    repo: str, run_id: str, token: str | None
) -> tuple[dict[str, dict], list[str]]:
    """Return (failing tests, job names that contributed)."""
    collected: dict[str, dict] = {}
    contributing: list[str] = []
    for job in failing_jobs(repo, run_id, token):
        if job.get("conclusion") not in {"failure", "timed_out"}:
            continue
        try:
            log = _api_text(f"/repos/{repo}/actions/jobs/{job['id']}/logs", token)
        except ApiError as exc:  # expired logs, permissions, one bad job
            print(
                f"warning: could not read logs of job {job['name']}: {exc}",
                file=sys.stderr,
            )
            continue
        found = parse_failed_tests(log)
        if found:
            contributing.append(job["name"])
        for node, info in found.items():
            collected.setdefault(node, info)
    return collected, contributing


def ancestry(repo: str, upstream_sha: str, head_sha: str, token: str | None) -> str:
    """'upstream-is-ancestor' | 'not-an-ancestor' | 'unverified'."""
    try:
        payload = _api(f"/repos/{repo}/compare/{upstream_sha}...{head_sha}", token)
    except ApiError:
        return "unverified"
    if payload.get("behind_by") == 0 and payload.get("status") in {
        "ahead",
        "identical",
    }:
        return "upstream-is-ancestor"
    return "not-an-ancestor"


def resolve_python(tree: str) -> str | None:
    """The interpreter for one checkout: HERMES_PYTHON, then <tree>/.venv.

    No silent fallback: running one tree under the other tree's or the global
    interpreter would report a pass/fail that belongs to neither checkout.
    """
    explicit = os.environ.get("HERMES_PYTHON")
    if explicit and os.path.exists(explicit):
        return explicit
    candidate = os.path.join(tree, ".venv", "bin", "python")
    return candidate if os.path.exists(candidate) else None


def tree_head(tree: str) -> str | None:
    """The commit a checkout is actually at, or None when git cannot say."""
    try:
        proc = subprocess.run(
            ["git", "-C", tree, "rev-parse", "HEAD"],
            capture_output=True,
            text=True,
            encoding="utf-8",
            errors="replace",
            timeout=30,
            check=False,
        )
    except (OSError, subprocess.SubprocessError):
        return None
    if proc.returncode != 0:
        return None
    return proc.stdout.strip() or None


def _test_env(home: str) -> dict[str, str]:
    env = {key: value for key, value in os.environ.items() if key not in _ENV_STRIP}
    for key in _PROVIDER_KEYS:
        env[key] = ""
    env.update(
        TZ="UTC",
        LANG="C.UTF-8",
        PYTHONHASHSEED="0",
        HERMES_HOME=home,
    )
    return env


def run_node(tree: str, node: str, pytest_args: list[str], timeout: int) -> dict:
    """Run one test ID in one checkout. Returns {status, detail, python}."""
    python = resolve_python(tree)
    if python is None:
        return {
            "status": "unknown",
            "detail": f"no interpreter: set HERMES_PYTHON or create {tree}/.venv",
            "python": "",
        }
    with tempfile.TemporaryDirectory(prefix="hermes-classify-home-") as home:
        try:
            proc = subprocess.run(
                [python, "-m", "pytest", node, *pytest_args],
                cwd=tree,
                env=_test_env(home),
                capture_output=True,
                text=True,
                encoding="utf-8",
                errors="replace",
                timeout=timeout,
                check=False,
                stdin=subprocess.DEVNULL,
                start_new_session=True,
            )
        except subprocess.TimeoutExpired as exc:
            _kill_group(exc)
            return {
                "status": "unknown",
                "detail": f"timed out after {timeout}s",
                "python": python,
            }
        except (OSError, subprocess.SubprocessError) as exc:
            return {
                "status": "unknown",
                "detail": f"could not run: {exc}",
                "python": python,
            }
    output = f"{proc.stdout}\n{proc.stderr}"
    failures = parse_failed_tests(output)
    if node in failures:
        return {
            "status": "fail",
            "detail": failures[node]["message"] or failures[node]["kind"],
            "python": python,
        }
    if proc.returncode == 0:
        return {"status": "pass", "detail": "", "python": python}
    if proc.returncode in (4, 5) or "no tests ran" in output:
        return {
            "status": "missing",
            "detail": _first_error_line(output),
            "python": python,
        }
    # A non-zero exit with no FAILED line: collection error or a crashed run.
    return {
        "status": "unknown",
        "detail": _first_error_line(output) or f"exit {proc.returncode}",
        "python": python,
    }


def _kill_group(exc: subprocess.TimeoutExpired) -> None:
    """Kill the timed-out child's whole process group, not just the child.

    POSIX only: start_new_session=True gave the child its own group, and a
    pytest child that spawned helpers would otherwise outlive the timeout and
    keep holding the checkout. On Windows there is no group to signal here, so
    the caller's own timeout handling stands.
    """
    if os.name != "posix":
        return
    pid = getattr(exc, "pid", None) or getattr(getattr(exc, "args", None), "pid", None)
    if not pid:
        return
    sig = getattr(signal, "SIGKILL", signal.SIGTERM)
    try:
        pgid = os.getpgid(pid)
    except OSError:
        return
    try:
        os.killpg(pgid, sig)  # windows-footgun: ok — POSIX-only branch
    except (ProcessLookupError, PermissionError, OSError):
        pass


def _first_error_line(output: str) -> str:
    for line in output.splitlines():
        stripped = line.strip()
        if stripped.startswith(
            ("ERROR", "E   ", "FAILED", "ImportError", "ModuleNotFoundError")
        ):
            return stripped[:300]
    for line in output.splitlines():
        if line.strip():
            return line.strip()[:300]
    return ""


def classify(fork: dict, upstream: dict) -> str:
    """The decision table. Kept pure so it can be unit-tested."""
    if fork["status"] == "pass":
        return "not_reproduced"
    if fork["status"] in {"missing", "unknown"}:
        return "unknown"
    if upstream["status"] == "missing":
        return "fork_only"
    if upstream["status"] == "unknown":
        return "unknown"
    if upstream["status"] == "fail":
        return "inherited"
    return "fork_caused"


LABELS = ("inherited", "fork_caused", "not_reproduced", "fork_only", "unknown")


def summarise(results: list[dict]) -> dict:
    counts = {label: 0 for label in LABELS}
    for item in results:
        counts[item["classification"]] = counts.get(item["classification"], 0) + 1
    return counts


def render_table(results: list[dict]) -> str:
    width = min(max((len(item["node"]) for item in results), default=10), 100)
    lines = [
        f"{'TEST'.ljust(width)}  FORK     UPSTREAM  CLASSIFICATION",
        "-" * (width + 32),
    ]
    for item in results:
        node = item["node"]
        shown = node if len(node) <= width else node[: width - 3] + "..."
        lines.append(
            f"{shown.ljust(width)}  "
            f"{item['fork']['status'].ljust(8)} "
            f"{item['upstream']['status'].ljust(9)} "
            f"{item['classification']}"
        )
    return "\n".join(lines)


def read_tests_file(path: str) -> dict[str, dict]:
    """One node ID per line; blank lines and # comments skipped, duplicates folded."""
    tests: dict[str, dict] = {}
    with open(path, encoding="utf-8-sig") as handle:
        for number, raw in enumerate(handle, start=1):
            line = raw.strip()
            if not line or line.startswith("#"):
                continue
            if "::" not in line:
                print(
                    f"warning: {path}:{number}: not a test ID, skipped: {line}",
                    file=sys.stderr,
                )
                continue
            if line in tests:
                print(
                    f"warning: {path}:{number}: duplicate, folded: {line}",
                    file=sys.stderr,
                )
                continue
            tests[line] = {"kind": "FAILED", "message": ""}
    return tests


def load_cache(path: str, fingerprint: dict) -> dict[str, dict]:
    """Cached per-test results, only when they were produced by this same setup."""
    if not path or not os.path.exists(path):
        return {}
    try:
        with open(path, encoding="utf-8-sig") as handle:
            payload = json.load(handle)
    except (OSError, ValueError) as exc:
        raise CacheError(f"cannot read --cache {path}: {exc}") from exc
    if not isinstance(payload, dict) or payload.get("fingerprint") != fingerprint:
        print(
            f"warning: ignoring {path}: it was written for a different run",
            file=sys.stderr,
        )
        return {}
    results = payload.get("results")
    return results if isinstance(results, dict) else {}


def save_cache(path: str, fingerprint: dict, results: dict[str, dict]) -> None:
    """Write the cache atomically so a crash mid-write cannot truncate it."""
    directory = os.path.dirname(os.path.abspath(path)) or "."
    handle, temp_path = tempfile.mkstemp(
        dir=directory, prefix=".classify-cache-", suffix=".json"
    )
    try:
        with os.fdopen(handle, "w", encoding="utf-8") as stream:
            json.dump(
                {"fingerprint": fingerprint, "results": results},
                stream,
                indent=1,
                sort_keys=True,
            )
            stream.write("\n")
        os.replace(temp_path, path)
    except BaseException:
        if os.path.exists(temp_path):
            os.unlink(temp_path)
        raise


def _check_tree(
    label: str, tree: str, expected: str | None, allow_mismatch: bool
) -> str:
    actual = tree_head(tree)
    if expected is None:
        return f"{label}: {actual or 'unknown'} (no expected SHA given)"
    if actual is None:
        if allow_mismatch:
            print(
                f"warning: {label} {tree} is not a git checkout; {expected} unverified "
                "(--allow-tree-mismatch)",
                file=sys.stderr,
            )
            return f"{label}: unknown (expected {expected}, unverified)"
        raise SystemExit(
            f"error: {label} {tree} is not a git checkout; cannot verify {expected}"
        )
    if not actual.lower().startswith(
        expected.lower()[: len(actual)]
    ) and not expected.lower().startswith(actual.lower()):
        if allow_mismatch:
            print(
                f"warning: {label} {tree} is at {actual}, not {expected} (--allow-tree-mismatch)",
                file=sys.stderr,
            )
            return f"{label}: {actual} (expected {expected}, mismatch allowed)"
        raise SystemExit(
            f"error: {label} {tree} is at {actual}, not {expected}; pass --allow-tree-mismatch"
        )
    return f"{label}: {actual}"


class UsageError(RuntimeError):
    """A usage, input or validation problem that should exit 2."""


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(
        description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter
    )
    source = parser.add_mutually_exclusive_group(required=True)
    source.add_argument("--run-id", help="failed GitHub Actions run to read")
    source.add_argument(
        "--tests-file", help="file with one test ID per line (offline mode)"
    )
    parser.add_argument(
        "--repo", default=DEFAULT_REPO, help=f"owner/name (default {DEFAULT_REPO})"
    )
    parser.add_argument(
        "--upstream-sha",
        required=True,
        help="pinned upstream commit the fork is built on",
    )
    parser.add_argument(
        "--head-sha",
        help="fork commit that produced the run (default: the run's head_sha)",
    )
    parser.add_argument(
        "--fork-tree", default=".", help="checkout of the fork (default: cwd)"
    )
    parser.add_argument(
        "--upstream-tree", required=True, help="checkout of the pinned upstream commit"
    )
    parser.add_argument(
        "--pytest-args",
        default=None,
        help="pytest arguments appended to every run, shell-quoted (default: the CI shard deselection "
        f"{' '.join(DEFAULT_PYTEST_ARGS)!r})",
    )
    parser.add_argument(
        "--timeout", type=int, default=300, help="seconds per test (default 300)"
    )
    parser.add_argument(
        "--cache",
        help="JSON file that keeps per-test results between runs, so a slow suite can be resumed "
        "instead of restarted",
    )
    parser.add_argument(
        "--allow-tree-mismatch",
        action="store_true",
        help="continue when a checkout is not at the SHA it is supposed to be",
    )
    parser.add_argument(
        "--json", action="store_true", help="emit the JSON summary instead of the table"
    )
    return parser


def _from_run(
    args: argparse.Namespace, token: str | None
) -> tuple[dict, list[str], str | None]:
    """Failing tests and job names for one run, plus the head SHA to compare with."""
    if not token:
        raise UsageError("--run-id needs GH_TOKEN or GITHUB_TOKEN to read job logs")
    try:
        details = run_details(args.repo, args.run_id, token)
    except ApiError as exc:
        raise UsageError(f"cannot read run {args.run_id}: {exc}") from exc
    if details.get("status") != "completed":
        raise UsageError(
            f"run {args.run_id} is {details.get('status')}; wait for it to finish"
        )
    head_sha = args.head_sha or details.get("head_sha")
    try:
        tests, job_names = collect_from_run(args.repo, args.run_id, token)
    except ApiError as exc:
        raise UsageError(f"cannot read the jobs of run {args.run_id}: {exc}") from exc
    return tests, job_names, head_sha


def _from_file(args: argparse.Namespace) -> tuple[dict, list[str], str | None]:
    try:
        tests = read_tests_file(args.tests_file)
    except OSError as exc:
        raise UsageError(f"cannot read --tests-file {args.tests_file}: {exc}") from exc
    return tests, [], args.head_sha


def resolve_tests(
    args: argparse.Namespace, token: str | None
) -> tuple[dict, list[str], str | None]:
    """Where the failing tests come from: a run's logs or a file."""
    tests, job_names, head_sha = (
        _from_run(args, token) if args.run_id else _from_file(args)
    )
    if not tests:
        raise UsageError("no failing tests found")
    for tree in (args.fork_tree, args.upstream_tree):
        if not os.path.isdir(tree):
            raise UsageError(f"not a directory: {tree}")
    return tests, job_names, head_sha


def verify_checkouts(args: argparse.Namespace, head_sha: str | None) -> list[str]:
    """Refuse to compare two trees that are not the commits they claim to be."""
    try:
        checks = [
            _check_tree("fork", args.fork_tree, head_sha, args.allow_tree_mismatch),
            _check_tree(
                "upstream",
                args.upstream_tree,
                args.upstream_sha,
                args.allow_tree_mismatch,
            ),
        ]
    except SystemExit as exc:  # a checkout that is not the commit it claims to be
        raise UsageError(str(exc)) from exc
    for check in checks:
        print(check, file=sys.stderr)
    return checks


def ancestry_state(
    args: argparse.Namespace, head_sha: str | None, token: str | None
) -> str:
    if not head_sha:
        return "unverified"
    state = ancestry(args.repo, args.upstream_sha, head_sha, token)
    if state == "not-an-ancestor":
        raise UsageError(
            f"upstream {args.upstream_sha} is not an ancestor of head {head_sha}; "
            "the comparison would not mean anything"
        )
    return state


def classify_all(
    args: argparse.Namespace,
    tests: dict[str, dict],
    pytest_args: list[str],
    cached: dict[str, dict],
    fingerprint: dict,
) -> list[dict]:
    """Run every failing test in both checkouts, reusing cached results."""
    results = []
    for node in sorted(tests):
        if node in cached:
            results.append(cached[node])
            print(f"cached    {node}", file=sys.stderr)
            continue
        fork = run_node(args.fork_tree, node, pytest_args, args.timeout)
        upstream = run_node(args.upstream_tree, node, pytest_args, args.timeout)
        results.append(
            {
                "node": node,
                "ci_kind": tests[node]["kind"],
                "ci_message": tests[node]["message"],
                "fork": fork,
                "upstream": upstream,
                "classification": classify(fork, upstream),
            }
        )
        print(f"{results[-1]['classification']:<14} {node}", file=sys.stderr)
        if args.cache:
            cached[node] = results[-1]
            save_cache(args.cache, fingerprint, cached)
    return results


def emit(summary: dict, results: list[dict], args: argparse.Namespace) -> None:
    """The JSON summary, or the table plus the two lists that matter."""
    if args.json:
        print(json.dumps(summary, indent=2))
        return
    print(
        f"run {args.run_id or '(offline)'}  head {summary['head_sha'] or '?'}  "
        f"upstream {summary['upstream_sha']}"
    )
    print(
        f"ancestry: {summary['ancestry']}   pytest args: "
        f"{' '.join(summary['pytest_args']) or '(none)'}"
    )
    for check in summary["trees"]:
        print(check)
    if summary["jobs_read"]:
        print(f"jobs read: {', '.join(summary['jobs_read'])}")
    print()
    print(render_table(results))
    print()
    counts = summary["counts"]
    print(
        "summary: "
        + "  ".join(f"{label}={counts[label]}" for label in LABELS)
        + f"  total={len(results)}"
    )
    for label, heading in (
        ("inherited", "inherited (not the fork's to fix)"),
        ("fork_caused", "fork-caused (the fork's to fix)"),
    ):
        nodes = [item["node"] for item in results if item["classification"] == label]
        if nodes:
            print(f"\n{heading}:")
            for node in nodes:
                print(f"  {node}")


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    pytest_args = (
        list(DEFAULT_PYTEST_ARGS)
        if args.pytest_args is None
        else shlex.split(args.pytest_args)
    )
    try:
        tests, job_names, head_sha = resolve_tests(args, token)
        checks = verify_checkouts(args, head_sha)
        state = ancestry_state(args, head_sha, token)
        fingerprint = {
            "upstream_sha": args.upstream_sha,
            "head_sha": head_sha,
            "pytest_args": pytest_args,
            "fork_tree": os.path.abspath(args.fork_tree),
            "upstream_tree": os.path.abspath(args.upstream_tree),
        }
        cached = load_cache(args.cache, fingerprint) if args.cache else {}
    except (UsageError, CacheError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2

    results = classify_all(args, tests, pytest_args, cached, fingerprint)
    summary = {
        "repo": args.repo,
        "run_id": args.run_id,
        "head_sha": head_sha,
        "upstream_sha": args.upstream_sha,
        "ancestry": state,
        "trees": checks,
        "pytest_args": pytest_args,
        "jobs_read": job_names,
        "counts": summarise(results),
        "tests": results,
    }
    emit(summary, results, args)
    return 1 if summary["counts"]["unknown"] else 0


if __name__ == "__main__":
    sys.exit(main())
