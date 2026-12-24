"""The commit identity gate after the quota incident: no merge-commit copy check, no API per file,
and a rate-limited comment call that cannot turn a decided pull request red.

The failing run was `Commit author and committer` on a merge commit from main: the copy check read
upstream's contents one file per API call across 23,816 files, upstream answered 403/429, and the
step then died in `curl: (22)` while clearing its own comment, after the identity verdict had
already come back clean. These tests pin the three fixes.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest
import yaml

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts" / "ci"
WORKFLOW = Path(__file__).resolve().parents[2] / ".github" / "workflows" / "commit-identity.yml"
RANKS = SCRIPTS / "commit_author_ranks.json"
sys.path.insert(0, str(SCRIPTS))


def _env(name: str = "Upstream Person", email: str = "up@example.com") -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME=name,
               GIT_AUTHOR_EMAIL=email, GIT_COMMITTER_NAME=name, GIT_COMMITTER_EMAIL=email)
    return env


def git(repo: Path, *args: str, author: tuple[str, str] = ("Upstream Person", "up@example.com")) -> str:
    return subprocess.run(["git", *args], cwd=repo, env=_env(*author), capture_output=True, text=True,
                          encoding="utf-8", check=True, stdin=subprocess.DEVNULL, timeout=60).stdout


@pytest.fixture
def upstream(tmp_path: Path) -> dict:
    """Upstream's own repo, bare-cloned: main carries one commit."""
    work = tmp_path / "upstream-work"
    work.mkdir()
    git(work, "init", "-q", "-b", "main")
    (work / "README").write_text("x\n", encoding="utf-8")
    git(work, "add", "-A")
    git(work, "commit", "-q", "-m", "root", author=("Teknium", "127238744+teknium1@users.noreply.github.com"))
    bare = tmp_path / "upstream.git"
    git(tmp_path, "clone", "-q", "--bare", str(work), str(bare))
    return {"url": bare.as_uri(), "main": git(work, "rev-parse", "HEAD").strip()}


def account_commit(sha: str, parents: list[str], message: str = "c") -> dict:
    """A commit shaped like the API returns it, authored by one of the four accounts."""
    identity = {"name": "Abelion512", "email": "agen.salva@gmail.com", "date": "2026-12-23T12:25:00Z"}
    return {"sha": sha, "author": {"login": "Abelion512"}, "committer": {"login": "Abelion512"},
            "parents": [{"sha": parent} for parent in parents],
            "commit": {"message": message, "author": dict(identity), "committer": dict(identity)}}


def test_a_merge_commit_is_not_copy_checked(upstream, tmp_path):
    """The merge from main touched 23,816 files; its identity is judged, its content is not."""
    from upstream_identity import decide, load_ranks

    class Finder:
        def __init__(self):
            self.asked: list[str] = []
            self.notes: list[str] = []

        def check_commit(self, sha: str, committed_at: str):
            self.asked.append(sha)
            raise AssertionError("a merge commit must not be copy-checked")

    finder = Finder()
    merge = account_commit("a" * 40, ["b" * 40, "c" * 40], "Merge branch 'main' into ci/x")
    verdict = decide([merge], load_ranks(RANKS), "", upstream["url"], tmp_path / "upstream-clone",
                     association=None, finder=finder)
    assert verdict["violations"] == []
    assert finder.asked == []
    assert any("merge commit" in note for note in verdict["notes"]), verdict["notes"]


def test_a_single_parent_commit_is_still_copy_checked(upstream, tmp_path):
    """Skipping merge commits must not skip the copy check for ordinary commits."""
    from upstream_identity import decide, load_ranks

    class Finder:
        def __init__(self):
            self.asked: list[str] = []
            self.notes: list[str] = []

        def check_commit(self, sha: str, committed_at: str):
            self.asked.append(sha)

    finder = Finder()
    plain = account_commit("d" * 40, ["e" * 40])
    verdict = decide([plain], load_ranks(RANKS), "", upstream["url"], tmp_path / "upstream-clone",
                     association=None, finder=finder)
    assert finder.asked == ["d" * 40]
    assert verdict["violations"] == []


def test_upstream_blobs_come_from_the_clone_not_the_api(upstream, tmp_path):
    """A file's blob SHA is a local `git ls-tree`, so no upstream API call is made at all."""
    from copy_detection import Finder

    clone = tmp_path / "upstream-clone"
    clone.mkdir()
    git(clone, "init", "-q")
    git(clone, "fetch", "-q", "--filter=blob:none", "--no-tags", upstream["url"],
        "+refs/heads/main:refs/remotes/upstream/main")

    class Api:
        def __init__(self):
            self.paths: list[str] = []

        def __call__(self, path: str):
            self.paths.append(path)
            raise AssertionError(f"the copy check must not read upstream through the API: {path}")

    api = Api()
    finder = Finder(api, "NousResearch/hermes-agent", "Abelion512/hermes-4gent", workdir=clone)
    main = upstream["main"]
    blob = finder.local.blob("README", "refs/remotes/upstream/main")
    assert len(blob) == 40, blob
    assert finder._restores_upstream("README", "1" * 40, main, ours_blob=blob) is True
    assert finder._restores_upstream("README", "1" * 40, main, ours_blob="f" * 40) is False
    assert api.paths == []


def test_a_commit_with_thousands_of_files_is_capped_and_says_so():
    """The comparison cap is a notice, never a silent pass."""
    from copy_detection import Finder

    class Api:
        def __call__(self, path: str):
            return []

    finder = Finder(Api(), "NousResearch/hermes-agent", "Abelion512/hermes-4gent", max_compared=2)
    files = {f"f{i}.py": "\n".join(f"+line {i}-{n}" for n in range(10)) for i in range(5)}
    assert finder.check("9" * 40, files, "2026-12-23T12:00:00Z") is None
    assert any("touches 5 files" in note for note in finder.notes), finder.notes


def _step() -> dict:
    workflow = yaml.safe_load(WORKFLOW.read_text(encoding="utf-8"))
    return next(step for step in workflow["jobs"]["identity"]["steps"]
                if step.get("name") == "Check every commit's author and committer")


def _run_step(tmp_path: Path, verdict: str, printed: str, verdict_exit: int) -> subprocess.CompletedProcess[str]:
    """Run the step with a stub curl that rate-limits every comment call and serves the rest."""
    scripts = tmp_path / "scripts" / "ci"
    scripts.mkdir(parents=True)
    (scripts / "upstream_identity.py").write_text(
        "import sys\n"
        "args = sys.argv[1:]\n"
        f"open(args[args.index('--out') + 1], 'w').write({verdict!r})\n"
        f"print({printed!r})\n"
        f"sys.exit({verdict_exit})\n",
        encoding="utf-8")
    stubs = tmp_path / "bin"
    stubs.mkdir()
    curl = stubs / "curl"
    curl.write_text(
        "#!/usr/bin/env bash\n"
        "for arg in \"$@\"; do\n"
        "  case \"$arg\" in\n"
        "    */issues/*) echo 'curl: (22) The requested URL returned error: 403' >&2; exit 22;;\n"
        "  esac\n"
        "done\n"
        "echo '[]'\n",
        encoding="utf-8")
    curl.chmod(0o755)
    env = {**os.environ, "PATH": f"{stubs}:{os.environ['PATH']}", "GH_TOKEN": "t",
           "GITHUB_API_URL": "https://api.github.com", "REPO": "Abelion512/hermes-4gent", "PR": "550",
           "BRANCH": "ci/x", "UPSTREAM": "NousResearch/hermes-agent", "GITHUB_STEP_SUMMARY": str(tmp_path / "s.md")}
    return subprocess.run(["bash", "-euo", "pipefail", "-c", _step()["run"]], cwd=tmp_path, env=env,
                          capture_output=True, text=True, timeout=120, check=False)


def test_a_rate_limited_comment_call_does_not_fail_a_clean_pull_request(tmp_path):
    """The run that failed: the verdict was clean, the comment call 403'd, and the step went red."""
    ran = _run_step(tmp_path, '{"violations": []}', "", 0)
    assert ran.returncode == 0, (ran.returncode, ran.stdout, ran.stderr)
    assert "All 0 commit(s) carry an allowed identity" in ran.stdout, ran.stdout
    assert "could not be" in ran.stderr and "the verdict stands" in ran.stderr, ran.stderr


def test_a_violation_still_fails_when_the_comment_call_is_rate_limited(tmp_path):
    """A rate limit hides the note; it never hides the violation."""
    violation = f"{'1' * 40}\tauthor\tAbelion512\tagen.salva@gmail.com\tnot one of the four allowed accounts"
    ran = _run_step(tmp_path, '{"violations": [{"sha": "1" * 40}]}', violation, 1)
    assert ran.returncode == 1, (ran.returncode, ran.stdout, ran.stderr)
    assert "identity field(s) outside the four allowed accounts" in ran.stdout, ran.stdout
    assert "could not be" in ran.stderr and "the verdict stands" in ran.stderr, ran.stderr
