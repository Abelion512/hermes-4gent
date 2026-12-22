"""scripts/ci/check_upstream_merge_method.py on temp git repos and a file-backed API.

The guard has two modes because a merge method is not visible before the merge: a pull request is
refused when the repository offers no merge commit at all, and a push is refused when a squash merge
carries upstream work.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts" / "ci"


def _git_env(name: str = "Abelion512", email: str = "agen.salva@gmail.com") -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME=name,
               GIT_AUTHOR_EMAIL=email, GIT_COMMITTER_NAME=name, GIT_COMMITTER_EMAIL=email)
    return env


def git(repo: Path, *args: str, author: tuple[str, str] = ("Abelion512", "agen.salva@gmail.com")) -> str:
    return subprocess.run(["git", *args], cwd=repo, env=_git_env(*author), capture_output=True,
                          text=True, encoding="utf-8", check=True, stdin=subprocess.DEVNULL,
                          timeout=60).stdout


def commit(repo: Path, files: dict[str, str], message: str = "c",
           author: tuple[str, str] = ("Abelion512", "agen.salva@gmail.com")) -> str:
    for rel, content in files.items():
        path = repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "--allow-empty", "-m", message, author=author)
    return git(repo, "rev-parse", "HEAD").strip()


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    root = tmp_path / "repo"
    root.mkdir()
    git(root, "init", "-q", "-b", "main")
    git(root, "update-ref", "refs/remotes/origin/main", commit(root, {"README": "x\n"}, "root"))
    git(root, "checkout", "-q", "-b", "pr")
    return root


class Step:
    """The step as CI runs it: env, GITHUB_OUTPUT, and an API answered from files under api/."""

    def __init__(self, tmp_path: Path):
        self.runner_temp = tmp_path / "runner-temp"
        self.runner_temp.mkdir()
        self.output = tmp_path / "github-output"
        self.api = tmp_path / "api"
        self.api.mkdir()

    def answer(self, path: str, data: object) -> None:
        # A file:// URL has no query string: urlopen resolves ``.../commits?per_page=100`` to the
        # file ``.../commits``, so the answer lands where the script actually looks.
        target = self.api / path.split("?", 1)[0].lstrip("/")
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(json.dumps(data), encoding="utf-8")

    def run(self, repo: Path, *args: str, **env: str) -> subprocess.CompletedProcess:
        full_env = dict(_git_env(), RUNNER_TEMP=str(self.runner_temp), GITHUB_OUTPUT=str(self.output),
                        GITHUB_STEP_SUMMARY=str(self.output), GITHUB_REPOSITORY="o/r",
                        _HERMES_API_BASE=f"file://{self.api}")
        full_env.update(env)
        return subprocess.run([sys.executable, str(SCRIPTS / "check_upstream_merge_method.py"), *args],
                              cwd=repo, env=full_env, capture_output=True, text=True,
                              encoding="utf-8", stdin=subprocess.DEVNULL, timeout=120, check=False)

    def artifact(self) -> list[dict]:
        path = self.runner_temp / "review-status" / "upstream-method" / "review-status.json"
        return json.loads(path.read_text(encoding="utf-8").removeprefix("review_status="))


@pytest.fixture
def step(tmp_path: Path) -> Step:
    return Step(tmp_path)


def _base(repo: Path) -> str:
    return git(repo, "rev-parse", "origin/main").strip()


def test_his_own_pr_passes_whatever_the_repo_allows(repo, step):
    commit(repo, {"a": "1"}, "feat: mine")
    step.answer("/repos/o/r", {"allow_merge_commit": False})
    passed = step.run(repo, _HERMES_PR_BASE_SHA=_base(repo), _HERMES_PR_HEAD_SHA="HEAD")
    assert passed.returncode == 0, passed.stdout
    assert step.artifact() == []


def test_an_upstream_pr_passes_when_a_merge_commit_is_available(repo, step):
    commit(repo, {"a": "1"}, "fix: theirs", author=("Upstream Person", "up@example.com"))
    step.answer("/repos/o/r", {"allow_merge_commit": True})
    passed = step.run(repo, _HERMES_PR_BASE_SHA=_base(repo), _HERMES_PR_HEAD_SHA="HEAD")
    assert passed.returncode == 0, passed.stdout
    assert "land this PR with a merge commit" in passed.stdout


def test_an_upstream_pr_fails_when_the_repo_can_only_squash(repo, step):
    commit(repo, {"a": "1"}, "fix: theirs\n\nUpstream-PR: NousResearch/hermes-agent#173490")
    step.answer("/repos/o/r", {"allow_merge_commit": False})
    failed = step.run(repo, _HERMES_PR_BASE_SHA=_base(repo), _HERMES_PR_HEAD_SHA="HEAD")
    assert failed.returncode == 1, failed.stdout
    assert "cannot merge one" in failed.stdout
    [status] = step.artifact()
    assert status["source"] == "upstream method"


def test_unreadable_merge_settings_are_reported_as_unverified(repo, step):
    """An unreadable setting says nothing about the PR, so the guard names the gap and does not block."""
    commit(repo, {"a": "1"}, "fix: theirs", author=("Upstream Person", "up@example.com"))
    passed = step.run(repo, _HERMES_PR_BASE_SHA=_base(repo), _HERMES_PR_HEAD_SHA="HEAD")
    assert passed.returncode == 0, passed.stdout
    assert "unverified, not refused" in passed.stdout
    assert "Re-run the job" not in passed.stdout
    assert step.artifact() == []


def test_a_squash_of_an_upstream_pr_fails_on_the_push(repo, step):
    before = _base(repo)
    commit(repo, {"a": "1"}, "fix(gateway): theirs (#429)")
    step.answer("/repos/o/r/pulls/429/commits?per_page=100", [
        {"sha": "a" * 40, "author": {"login": "shengting"},
         "commit": {"author": {"email": "s@example.com"}, "message": "fix(gateway): theirs"}},
    ])
    failed = step.run(repo, "--merged", _HERMES_PUSH_BEFORE=before, _HERMES_PUSH_AFTER="HEAD")
    assert failed.returncode == 1, failed.stdout
    assert "was squash-merged" in failed.stdout and "#429" in failed.stdout


def test_a_squash_of_his_own_pr_passes(repo, step):
    before = _base(repo)
    commit(repo, {"a": "1"}, "feat: mine (#430)")
    step.answer("/repos/o/r/pulls/430/commits?per_page=100", [
        {"sha": "b" * 40, "author": {"login": "Abelion512"},
         "commit": {"author": {"email": "agen.salva@gmail.com"}, "message": "feat: mine"}},
    ])
    passed = step.run(repo, "--merged", _HERMES_PUSH_BEFORE=before, _HERMES_PUSH_AFTER="HEAD")
    assert passed.returncode == 0, passed.stdout


def test_a_squash_whose_pr_cannot_be_read_fails_closed(repo, step):
    before = _base(repo)
    commit(repo, {"a": "1"}, "fix: theirs (#431)")
    failed = step.run(repo, "--merged", _HERMES_PUSH_BEFORE=before, _HERMES_PUSH_AFTER="HEAD")
    assert failed.returncode == 1, failed.stdout
    assert "could not be read" in failed.stdout


def test_a_flag_with_no_value_does_not_crash_the_push_check(repo, step):
    """``--base`` as the last argument used to raise IndexError; it now falls back to the event base."""
    commit(repo, {"a": "1"}, "feat: mine")
    step.answer("/repos/o/r", {"allow_merge_commit": True})
    passed = step.run(repo, "--merged", "--base")
    assert passed.returncode == 0, passed.stdout
    assert "Traceback" not in passed.stderr


def test_an_empty_commit_message_does_not_crash_the_push_check(repo, step):
    """Git allows an empty message; reading its subject used to raise IndexError before any match."""
    git(repo, "commit", "-q", "--allow-empty", "--allow-empty-message", "-m", "")
    step.answer("/repos/o/r", {"allow_merge_commit": True})
    passed = step.run(repo, "--merged", _HERMES_PUSH_BEFORE=_base(repo), _HERMES_PUSH_AFTER="HEAD")
    assert passed.returncode == 0, passed.stdout
    assert "Traceback" not in passed.stderr

class _SettingsServer:
    """A real HTTP endpoint, so a token read can be refused while the anonymous one answers."""

    def __init__(self, answers: dict[bool, tuple[int, dict]]):
        self.answers = answers
        self.seen: list[bool] = []

    def __enter__(self) -> _SettingsServer:
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        import threading

        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                authorised = bool(self.headers.get("Authorization"))
                outer.seen.append(authorised)
                status, body = outer.answers.get(authorised, (403, {"message": "API rate limit exceeded"}))
                payload = json.dumps(body).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *_args):  # keep the test output quiet
                return

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        return self

    def __exit__(self, *_exc) -> None:
        self.server.shutdown()
        self.server.server_close()


def test_a_refused_token_read_is_retried_anonymously(repo, step):
    """A public repository answers its settings anonymously when the token's budget is spent."""
    commit(repo, {"a": "1"}, "fix: theirs", author=("Upstream Person", "up@example.com"))
    with _SettingsServer({False: (200, {"allow_merge_commit": True})}) as server:
        passed = step.run(repo, _HERMES_PR_BASE_SHA=_base(repo), _HERMES_PR_HEAD_SHA="HEAD",
                          GITHUB_TOKEN="spent", _HERMES_API_BASE=server.base)
        assert passed.returncode == 0, passed.stdout
        assert "land this PR with a merge commit" in passed.stdout
        assert server.seen == [True, False]


def test_a_repo_that_refuses_both_reads_is_unverified_not_blocked(repo, step):
    commit(repo, {"a": "1"}, "fix: theirs", author=("Upstream Person", "up@example.com"))
    with _SettingsServer({}) as server:
        passed = step.run(repo, _HERMES_PR_BASE_SHA=_base(repo), _HERMES_PR_HEAD_SHA="HEAD",
                          GITHUB_TOKEN="spent", _HERMES_API_BASE=server.base)
        assert passed.returncode == 0, passed.stdout
        assert "unverified, not refused" in passed.stdout
        assert server.seen == [True, False]


def test_an_anonymous_answer_that_disallows_merges_still_fails(repo, step):
    """The retry must not soften a real answer: a repo with merge commits off is still refused."""
    commit(repo, {"a": "1"}, "fix: theirs", author=("Upstream Person", "up@example.com"))
    with _SettingsServer({False: (200, {"allow_merge_commit": False})}) as server:
        failed = step.run(repo, _HERMES_PR_BASE_SHA=_base(repo), _HERMES_PR_HEAD_SHA="HEAD",
                          GITHUB_TOKEN="spent", _HERMES_API_BASE=server.base)
        assert failed.returncode == 1, failed.stdout
        assert "cannot merge one" in failed.stdout


class _ForeignPullServer:
    """An API where #174211 does not exist here: 404 for it, 200 for the repo settings."""

    def __init__(self):
        self.paths: list[str] = []

    def __enter__(self) -> _ForeignPullServer:
        from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
        import threading

        outer = self

        class Handler(BaseHTTPRequestHandler):
            def do_GET(self):
                outer.paths.append(self.path)
                if "/pulls/174211" in self.path:
                    status, body = 404, {"message": "Not Found"}
                elif self.path.rstrip("/").endswith("/repos/o/r"):
                    status, body = 200, {"allow_merge_commit": False}
                else:
                    status, body = 404, {"message": "Not Found"}
                payload = json.dumps(body).encode("utf-8")
                self.send_response(status)
                self.send_header("Content-Type", "application/json")
                self.send_header("Content-Length", str(len(payload)))
                self.end_headers()
                self.wfile.write(payload)

            def log_message(self, *_args):
                return

        self.server = ThreadingHTTPServer(("127.0.0.1", 0), Handler)
        self.thread = threading.Thread(target=self.server.serve_forever, daemon=True)
        self.thread.start()
        self.base = f"http://127.0.0.1:{self.server.server_address[1]}"
        return self

    def __exit__(self, *_exc) -> None:
        self.server.shutdown()
        self.server.server_close()


def test_a_squash_that_names_an_upstream_pr_is_not_ours_and_passes(repo, step):
    """#174211 is a PR in the upstream repository; the push must not go red over a number we never had."""
    before = _base(repo)
    commit(repo, {"a": "1"}, "chore: pin main to upstream (#174211)")
    with _ForeignPullServer() as server:
        passed = step.run(repo, "--merged", _HERMES_PUSH_BEFORE=before, _HERMES_PUSH_AFTER="HEAD",
                          _HERMES_API_BASE=server.base)
        assert passed.returncode == 0, passed.stdout
        assert "#174211 is not a pull request in o/r" in passed.stdout
        assert any("/pulls/174211" in path for path in server.paths)
