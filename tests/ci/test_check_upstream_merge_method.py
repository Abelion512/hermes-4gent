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
                        _HERMES_API_BASE=f"file://{self.api}", **env)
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


def test_unreadable_merge_settings_fail_closed(repo, step):
    commit(repo, {"a": "1"}, "fix: theirs", author=("Upstream Person", "up@example.com"))
    failed = step.run(repo, _HERMES_PR_BASE_SHA=_base(repo), _HERMES_PR_HEAD_SHA="HEAD")
    assert failed.returncode == 1, failed.stdout
    assert "merge methods could not be read" in failed.stdout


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
