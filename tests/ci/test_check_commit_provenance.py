"""scripts/ci/check_commit_provenance.py on real temp git repos: which upstream claim keeps its author.

The guard reads a PR's commits and judges the ones that say where they came from, then compares a
commit that says nothing against upstream's own commits by content: his own work stays green
however it was authored, unless the content is upstream's under someone else's name.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts" / "ci"


def _git_env(name: str = "Main", email: str = "main@example.com") -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME=name,
               GIT_AUTHOR_EMAIL=email, GIT_COMMITTER_NAME=name, GIT_COMMITTER_EMAIL=email)
    return env


def git(repo: Path, *args: str, author: tuple[str, str] = ("Main", "main@example.com")) -> str:
    return subprocess.run(["git", *args], cwd=repo, env=_git_env(*author), capture_output=True,
                          text=True, encoding="utf-8", check=True, stdin=subprocess.DEVNULL,
                          timeout=60).stdout


def commit(repo: Path, files: dict[str, str], message: str = "c",
           author: tuple[str, str] = ("Main", "main@example.com")) -> str:
    for rel, content in files.items():
        path = repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "--allow-empty", "-m", message, author=author)
    return git(repo, "rev-parse", "HEAD").strip()


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    """A repo whose origin/main is its root commit, with a branch to judge against it."""
    root = tmp_path / "repo"
    root.mkdir()
    git(root, "init", "-q", "-b", "main")
    git(root, "update-ref", "refs/remotes/origin/main", commit(root, {"README": "x\n"}, "root"))
    git(root, "checkout", "-q", "-b", "pr")
    return root


class Step:
    def __init__(self, tmp_path: Path):
        self.runner_temp = tmp_path / "runner-temp"
        self.runner_temp.mkdir()
        self.output = tmp_path / "github-output"
        self.summary = tmp_path / "step-summary"

    def run(self, repo: Path, *args: str, **env: str) -> subprocess.CompletedProcess:
        full_env = dict(_git_env(), RUNNER_TEMP=str(self.runner_temp), GITHUB_OUTPUT=str(self.output),
                        GITHUB_STEP_SUMMARY=str(self.summary), **env)
        return subprocess.run([sys.executable, str(SCRIPTS / "check_commit_provenance.py"), *args],
                              cwd=repo, env=full_env, capture_output=True, text=True,
                              encoding="utf-8", stdin=subprocess.DEVNULL, timeout=120, check=False)

    def artifact(self) -> list[dict]:
        path = self.runner_temp / "review-status" / "author-preserved" / "review-status.json"
        return json.loads(path.read_text(encoding="utf-8").removeprefix("review_status="))


@pytest.fixture
def step(tmp_path: Path) -> Step:
    return Step(tmp_path)


def _base(repo: Path) -> str:
    return git(repo, "rev-parse", "origin/main").strip()


def test_his_own_commits_are_never_judged(repo, step):
    commit(repo, {"a": "1"}, "feat: mine")
    commit(repo, {"b": "2"}, "fix: also mine")
    passed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert passed.returncode == 0, passed.stdout
    assert step.artifact() == []


def test_a_cherry_pick_that_keeps_the_author_passes(repo, step):
    original = commit(repo, {"up": "1"}, "fix(up): theirs",
                      author=("Upstream Person", "up@example.com"))
    git(repo, "checkout", "-q", "pr")
    commit(repo, {"ours": "1"}, f"fix(up): theirs\n\n(cherry picked from commit {original})",
           author=("Upstream Person", "up@example.com"))
    passed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert passed.returncode == 0, passed.stdout
    assert "Every upstream claim keeps its author" in passed.stdout


def test_a_cherry_pick_under_his_own_name_fails(repo, step):
    original = commit(repo, {"up": "1"}, "fix(up): theirs",
                      author=("Upstream Person", "up@example.com"))
    git(repo, "checkout", "-q", "pr")
    commit(repo, {"ours": "1"}, f"fix(up): theirs\n\n(cherry picked from commit {original})")
    failed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert failed.returncode == 1, failed.stdout
    assert "::error::" in failed.stdout and "carries Main <main@example.com>" in failed.stdout
    [status] = step.artifact()
    assert status["source"] == "author preserved"
    assert status["results"][0]["title"] == "Author not preserved"


def test_a_credit_in_a_trailer_is_not_an_author(repo, step):
    """The #429/#430/#431 shape: the upstream author is named in a trailer, the commit is not theirs."""
    commit(repo, {"g": "1"}, "fix(gateway): theirs\n\n"
                             "Original-Author: shengting <shengting@users.noreply.github.com>\n"
                             "Upstream-PR: NousResearch/hermes-agent#173490")
    failed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert failed.returncode == 1, failed.stdout
    assert "says it carries shengting" in failed.stdout
    assert "names no commit to check" in failed.stdout


def test_a_claim_on_a_commit_this_repository_does_not_have_fails(repo, step):
    commit(repo, {"g": "1"}, "fix(gateway): theirs\n\n"
                             "Upstream-Commit: 0123456789abcdef0123456789abcdef01234567\n"
                             "Upstream-PR: NousResearch/hermes-agent#173575")
    failed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert failed.returncode == 1, failed.stdout
    assert "is not in this repository" in failed.stdout


def test_an_upstream_claim_on_a_commit_main_never_had_fails(repo, step):
    """A claim to an unmerged upstream PR: the commit exists here, but not in main's history."""
    side = commit(repo, {"s": "1"}, "fix: on the branch only")
    commit(repo, {"g": "1"}, "fix(gateway): theirs\n\n"
                             f"Upstream-Commit: {side}\n"
                             "Upstream-PR: NousResearch/hermes-agent#173464")
    failed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert failed.returncode == 1, failed.stdout
    assert "which is not in main's history" in failed.stdout


def test_a_cherry_pick_from_an_upstream_commit_we_do_not_have_is_a_notice(repo, step):
    """`-x` records upstream's commit; a reconcile may not have brought it here yet. Not a failure."""
    commit(repo, {"g": "1"}, "fix(gateway): theirs\n\n"
                             "(cherry picked from commit 0123456789abcdef0123456789abcdef01234567)",
           author=("Upstream Person", "up@example.com"))
    passed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert passed.returncode == 0, passed.stdout
    assert "::notice::" in passed.stdout and "does not have" in passed.stdout
    assert step.artifact() == []


def test_a_merge_commit_is_not_judged(repo, step):
    commit(repo, {"a": "1"}, "feat: mine")
    git(repo, "checkout", "-q", "-b", "other", "origin/main")
    commit(repo, {"o": "1"}, "feat: other")
    git(repo, "checkout", "-q", "pr")
    git(repo, "merge", "-q", "--no-ff", "-m",
        "Merge branch other\n\nOriginal-Author: Someone <someone@example.com>", "other")
    passed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert passed.returncode == 0, passed.stdout


def test_an_unresolvable_head_fails_closed(repo, step):
    failed = step.run(repo, "--base", _base(repo), "--head", "deadbeef")
    assert failed.returncode == 1, failed.stdout
    assert "could not run" in failed.stdout


def test_a_flag_with_no_value_falls_back_instead_of_crashing(repo, step):
    """``--base`` as the last argument used to raise IndexError; it now falls back to origin/main."""
    commit(repo, {"a": "1"}, "feat: mine")
    passed = step.run(repo, "--head", "HEAD", "--base")
    assert passed.returncode == 0, passed.stdout
    assert "Traceback" not in passed.stderr


def test_a_faithful_cherry_pick_passes_and_is_still_reported_as_the_wrong_way_in(repo, step):
    """The author is upstream's own, so the claim is honest; the method is still not the way in."""
    original = commit(repo, {"up": "1"}, "fix(up): theirs",
                      author=("Upstream Person", "up@example.com"))
    git(repo, "checkout", "-q", "pr")
    commit(repo, {"ours": "1"}, f"fix(up): theirs\n\n(cherry picked from commit {original})",
           author=("Upstream Person", "up@example.com"))
    passed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert passed.returncode == 0, passed.stdout
    assert "is a cherry-pick of" in passed.stdout
    assert "merge it with a merge commit" in passed.stdout
    assert "::error::" not in passed.stdout
    assert step.artifact() == []


def test_the_guidance_takes_the_whole_branch_not_a_cherry_pick(repo, step):
    commit(repo, {"g": "1"}, "fix(gateway): theirs\n\n"
                             "Original-Author: Someone <someone@example.com>")
    failed = step.run(repo, "--base", _base(repo), "--head", "HEAD")
    assert failed.returncode == 1, failed.stdout
    assert "git merge --no-ff" in failed.stdout
    assert "cherry-pick -x" not in failed.stdout
    assert "the SHA decides" in failed.stdout


# ── The content tier: a copy that claims nothing is still caught by what it contains ──────────

def _stub_upstream(monkeypatch: pytest.MonkeyPatch, match: tuple[str, str] | None, repo: Path,
                   author: tuple[str, str] = ("Upstream Person", "up@example.com")) -> None:
    """Point the content tier at a fixed upstream answer, so no test fetches anything.

    The guard reads git from the process CWD (CI runs it inside the checkout), so the test moves
    there too.
    """
    monkeypatch.chdir(repo)
    from scripts.ci import check_commit_provenance as guard
    from scripts.ci import upstream_patch_index as index_module

    monkeypatch.setattr(index_module, "fetch_upstream", lambda *a, **k: "f" * 40)
    monkeypatch.setattr(index_module, "load_or_build", lambda *a, **k: {"patch_ids": {}, "line_sigs": {}})
    monkeypatch.setattr(index_module, "lookup", lambda index, sha: match)
    monkeypatch.setattr(guard, "author_of", lambda sha: author)
    guard.UNVERIFIED.clear()
    guard._UPSTREAM_INDEX = None


def test_a_copy_under_another_author_fails_even_with_no_claim(repo, monkeypatch):
    """#466's case: the commit says nothing about upstream, and its content is upstream's."""
    commit(repo, {"a": "1"}, "feat: my own work, honest")
    _stub_upstream(monkeypatch, ("abc123def4" + "0" * 30, "patch_id"), repo)

    from scripts.ci import check_commit_provenance as guard

    found = guard.problems(_base(repo), "HEAD", content=True)

    assert len(found) == 1, found
    assert "abc123def4" in found[0] and "patch_id" in found[0]
    assert "bring upstream's branch and merge it" in found[0]
    # #476: this repository never teaches cherry-pick, so neither does this tier.
    assert "cherry-pick" not in found[0]


def test_a_cherry_pick_with_unreadable_author_has_one_notice(repo, monkeypatch):
    original = commit(repo, {"up": "1"}, "fix(up): theirs",
                      author=("Upstream Person", "up@example.com"))
    commit(repo, {"ours": "1"}, f"fix(up): theirs\n\n(cherry picked from commit {original})",
           author=("Upstream Person", "up@example.com"))
    monkeypatch.chdir(repo)
    from scripts.ci import check_commit_provenance as guard

    monkeypatch.setattr(guard, "author_of", lambda sha: None)
    guard.UNVERIFIED.clear()
    assert guard.problems(_base(repo), "HEAD") == []
    assert len(guard.UNVERIFIED) == 1, guard.UNVERIFIED
    assert "cherry-pick of" in guard.UNVERIFIED[0]
    guard.UNVERIFIED.clear()


def test_a_copy_under_the_same_author_passes(repo, monkeypatch):
    """A real cherry-pick keeps the credit, so the content tier has nothing to say."""
    commit(repo, {"a": "1"}, "feat: taken work", author=("Upstream Person", "up@example.com"))
    _stub_upstream(monkeypatch, ("abc123def4" + "0" * 30, "patch_id"), repo,
                   author=("Upstream Person", "up@example.com"))

    from scripts.ci import check_commit_provenance as guard

    assert guard.problems(_base(repo), "HEAD", content=True) == []


def test_the_content_tier_is_off_unless_asked(repo, monkeypatch):
    """Without the flag the guard makes no upstream call at all: unit runs stay offline."""
    commit(repo, {"a": "1"}, "feat: my own work")
    called: list[str] = []
    from scripts.ci import upstream_patch_index as index_module

    monkeypatch.setattr(index_module, "fetch_upstream", lambda *a, **k: called.append("fetched") or "")
    from scripts.ci import check_commit_provenance as guard

    guard.UNVERIFIED.clear()
    guard._UPSTREAM_INDEX = None

    assert guard.problems(_base(repo), "HEAD") == []
    assert called == []
