"""The repository guards in scripts/ci, run as their workflow steps run them, on temp git repos.

Each guard is a step of .github/workflows/repo-guards.yml: it reads the checkout, prints its
verdict, exits non-zero to fail the step, and publishes a review_status line that the live PR
comment (scripts/ci/live_comment.py) parses.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts" / "ci"


def _git_env(name: str = "Main", email: str = "teknium@example.com") -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME=name,
               GIT_AUTHOR_EMAIL=email, GIT_COMMITTER_NAME=name, GIT_COMMITTER_EMAIL=email)
    return env


def git(repo: Path, *args: str, author: tuple[str, str] = ("Main", "teknium@example.com")) -> str:
    return subprocess.run(["git", *args], cwd=repo, env=_git_env(*author), capture_output=True,
                          text=True, encoding="utf-8", check=True, stdin=subprocess.DEVNULL, timeout=60).stdout


def commit(repo: Path, files: dict[str, str | bytes], author=("Main", "teknium@example.com")) -> str:
    for rel, content in files.items():
        path = repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_bytes(content if isinstance(content, bytes) else content.encode())
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "--allow-empty", "-m", "c", author=author)
    return git(repo, "rev-parse", "HEAD").strip()


@pytest.fixture
def repo(tmp_path: Path) -> Path:
    """A repo whose origin/main is its root commit."""
    root = tmp_path / "repo"
    root.mkdir()
    git(root, "init", "-q", "-b", "main")
    git(root, "update-ref", "refs/remotes/origin/main", commit(root, {"README": "x\n"}))
    return root


class Step:
    def __init__(self, tmp_path: Path):
        self.runner_temp = tmp_path / "runner-temp"
        self.runner_temp.mkdir()
        self.output = tmp_path / "github-output"
        self.summary = tmp_path / "step-summary"

    def run(self, repo: Path, script: str, *args: str, **env: str) -> subprocess.CompletedProcess:
        full_env = dict(_git_env(), RUNNER_TEMP=str(self.runner_temp), GITHUB_OUTPUT=str(self.output),
                        GITHUB_STEP_SUMMARY=str(self.summary), **env)
        return subprocess.run([sys.executable, str(SCRIPTS / script), *args], cwd=repo, env=full_env,
                              capture_output=True, text=True, encoding="utf-8",
                              stdin=subprocess.DEVNULL, timeout=120, check=False)

    def outputs(self) -> dict[str, str]:
        lines = self.output.read_text(encoding="utf-8").splitlines() if self.output.exists() else []
        return dict(line.split("=", 1) for line in lines)

    def review_status(self) -> list[dict]:
        return json.loads(self.outputs()["review_status"])

    def artifact(self, name: str) -> list[dict]:
        text = (self.runner_temp / "review-status" / name / "review-status.json").read_text(encoding="utf-8")
        return json.loads(text.removeprefix("review_status="))


@pytest.fixture
def step(tmp_path: Path) -> Step:
    return Step(tmp_path)


def test_infographic_images_fail_in_any_spelling_and_other_images_pass(repo, step):
    commit(repo, {"docs/assets/infographic.png": b"product", "infographic/notes.md": "text"})
    passed = step.run(repo, "check_infographic_images.py")
    assert passed.returncode == 0, passed.stdout
    assert step.review_status() == []

    commit(repo, {"pr/infograficos/a.PNG": b"img", "x/Infographic-v2/b.jpeg": b"img"})
    step.output.unlink()
    failed = step.run(repo, "check_infographic_images.py")
    assert failed.returncode == 1
    assert "::error::2 PR-infographic image(s) are tracked in git." in failed.stdout
    assert "  pr/infograficos/a.PNG\n" in failed.stdout
    assert step.review_status()[0]["results"][0]["title"] == "PR infographic committed to the repo"


def test_unrelated_history_fails_and_publishes_the_history_artifact(repo, step):
    commit(repo, {"a": "1"})
    assert step.run(repo, "check_common_ancestor.py").returncode == 0
    assert step.artifact("history-check") == []

    git(repo, "checkout", "-q", "--orphan", "orphan")
    commit(repo, {"b": "2"})
    failed = step.run(repo, "check_common_ancestor.py")
    assert failed.returncode == 1
    assert "::error::This PR has no common ancestor with main." in failed.stdout
    assert step.artifact("history-check")[0]["source"] == "unrelated histories"



def _merge_ref_checkout(repo: Path, branch: str) -> str:
    """Check out what a pull_request run checks out: main merged with the PR head (refs/pull/N/merge)."""
    head = git(repo, "rev-parse", branch).strip()
    git(repo, "checkout", "-q", "--detach", "origin/main")
    git(repo, "merge", "-q", "--no-ff", "--allow-unrelated-histories", "-m", "merge", head)
    return head


def test_orphan_pr_fails_even_when_the_checkout_is_the_merge_ref(repo, step):
    git(repo, "checkout", "-q", "--orphan", "orphan")
    commit(repo, {"b": "2"})
    head = _merge_ref_checkout(repo, "orphan")
    failed = step.run(repo, "check_common_ancestor.py", _HERMES_PR_HEAD_SHA=head)
    assert failed.returncode == 1, failed.stdout
    assert "::error::This PR has no common ancestor with main." in failed.stdout


def test_pr_that_merged_an_unrelated_root_fails(repo, step):
    git(repo, "checkout", "-q", "--orphan", "orphan")
    commit(repo, {"b": "2"})
    git(repo, "checkout", "-q", "-b", "graft", "main")
    git(repo, "merge", "-q", "--no-ff", "--allow-unrelated-histories", "-m", "graft", "orphan")
    orphan_root = git(repo, "rev-parse", "orphan").strip()
    head = _merge_ref_checkout(repo, "graft")
    failed = step.run(repo, "check_common_ancestor.py", _HERMES_PR_HEAD_SHA=head)
    assert failed.returncode == 1, failed.stdout
    [status] = step.artifact("history-check")
    assert status["results"][0]["title"] == "Unrelated history merged into this PR"
    assert status["results"][0]["detail"] == orphan_root


def test_related_pr_passes_and_an_unresolvable_head_fails_closed(repo, step):
    git(repo, "checkout", "-q", "-b", "feature")
    commit(repo, {"a": "1"})
    head = _merge_ref_checkout(repo, "feature")
    passed = step.run(repo, "check_common_ancestor.py", _HERMES_PR_HEAD_SHA=head)
    assert passed.returncode == 0, passed.stdout
    assert step.artifact("history-check") == []

    for missing in ("", "0" * 40):
        failed = step.run(repo, "check_common_ancestor.py", _HERMES_PR_HEAD_SHA=missing)
        assert failed.returncode == 1, failed.stdout
        assert step.artifact("history-check")[0]["results"][0]["title"] == "PR head unavailable"

def _upstream_at_origin_main(repo: Path) -> None:
    """An upstream ref that does not hold this branch's own commits: a definite "not upstream"."""
    git(repo, "update-ref", "refs/remotes/upstream/main",
        git(repo, "rev-parse", "refs/remotes/origin/main").strip())


def test_only_unmapped_human_emails_fail_the_contributor_check(repo, step):
    _upstream_at_origin_main(repo)
    commit(repo, {"contributors/emails/mapped@x.org": "alice\n",
                  "scripts/releases/authors_legacy.py": 'AUTHOR_MAP = {"legacy@y.org": "bob"}\n'})
    for email in ("mapped@x.org", "legacy@y.org", "12+c@users.noreply.github.com",
                  "noreply@anthropic.com"):
        commit(repo, {email: "x"}, author=("Known", email))
    assert step.run(repo, "check_contributor_emails.py").returncode == 0
    assert step.artifact("contributor-check") == []

    commit(repo, {"u": "1"}, author=("Zoë New", "zoe@example.net"))
    failed = step.run(repo, "check_contributor_emails.py")
    assert failed.returncode == 1
    assert "python3 scripts/add_contributor.py zoe@example.net <github-username>" in failed.stdout
    [status] = step.artifact("contributor-check")
    assert status["results"][0]["detail"] == "zoe@example.net (Zoë New)"


def test_unmapped_author_on_a_commit_upstream_already_has_passes(repo, step):
    # The fork keeps an upstream commit's SHA as it is, so that commit can never be rewritten here:
    # its author is upstream's contributor, not a new one in this repository.
    upstream = commit(repo, {"upstream.txt": "x\n"}, author=("Upstream Dev", "dev@upstream.example"))
    git(repo, "update-ref", "refs/remotes/upstream/main", upstream)
    assert step.run(repo, "check_contributor_emails.py").returncode == 0
    assert step.artifact("contributor-check") == []


def test_unmapped_author_on_a_fork_commit_still_fails(repo, step):
    # Same repo, same unmapped-email rule, but this commit is ours: nothing upstream holds its SHA,
    # so a rewrite is possible and the guard keeps failing on it.
    upstream = commit(repo, {"upstream.txt": "x\n"}, author=("Upstream Dev", "dev@upstream.example"))
    git(repo, "update-ref", "refs/remotes/upstream/main", upstream)
    commit(repo, {"fork.txt": "y\n"}, author=("Fork Dev", "fork@example.net"))
    failed = step.run(repo, "check_contributor_emails.py")
    assert failed.returncode == 1
    [status] = step.artifact("contributor-check")
    assert status["results"][0]["detail"] == "fork@example.net (Fork Dev)", "only the fork commit is reported"


def test_without_an_upstream_answer_the_author_is_reported_unverified_not_failed(repo, step):
    # No upstream ref in the checkout and no token to ask: the tool could not answer, which says
    # nothing about the PR. It is printed as unverified and the step stays green.
    commit(repo, {"fork.txt": "y\n"}, author=("Fork Dev", "fork@example.net"))
    result = step.run(repo, "check_contributor_emails.py", GITHUB_TOKEN="", GH_TOKEN="")
    assert result.returncode == 0
    assert "could not read whether" in result.stdout
    assert "could not be checked against upstream main" in result.stdout
    assert step.artifact("contributor-check") == []


def test_contributor_check_matches_a_mapping_whatever_case_the_commit_uses(repo, step):
    # The directory cannot hold two case variants of one email (case-collision guard),
    # so a commit stamped `Mapped@` must pass through the `mapped@` file.
    _upstream_at_origin_main(repo)
    commit(repo, {"contributors/emails/mapped@x.org": "alice\n",
                  "scripts/releases/authors_legacy.py": 'AUTHOR_MAP = {"legacy@y.org": "bob"}\n'})
    for email in ("Mapped@X.org", "LEGACY@y.org"):
        commit(repo, {email: "x"}, author=("Known", email))
    assert step.run(repo, "check_contributor_emails.py").returncode == 0

    # A folder named like the email is not a mapping: release notes read files only.
    commit(repo, {"contributors/emails/jane@example.com/login.txt": "jane\n"})
    commit(repo, {"j": "1"}, author=("Jane", "Jane@example.com"))
    assert step.run(repo, "check_contributor_emails.py").returncode == 1


def _load_contributor_guard():
    """Import the contributor guard by path: it is a workflow step script, not a package module."""
    import importlib.util

    root = SCRIPTS.parents[1]
    if str(root) not in sys.path:
        sys.path.insert(0, str(root))
    spec = importlib.util.spec_from_file_location("check_contributor_emails",
                                                 SCRIPTS / "check_contributor_emails.py")
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_both_noreply_forms_are_recognised(monkeypatch):
    # contributors/README.md documents both forms as auto-resolving; the guard must agree.
    guard = _load_contributor_guard()
    monkeypatch.setattr(guard, "_login_exists", lambda login: login == "roborick")
    assert guard.is_mapped("12+c@users.noreply.github.com", "") is True
    assert guard.is_mapped("roborick@users.noreply.github.com", "") is True


def test_bare_noreply_needs_a_verified_account(monkeypatch):
    # The local part is user-controlled, so a bare address alone maps nothing. The address has to be
    # one contributors/emails/ does not already map: roborick is a mapped upstream author there, so it
    # answers from the map and never reaches this probe (see test_both_noreply_forms_are_recognised).
    guard = _load_contributor_guard()
    monkeypatch.setattr(guard, "_login_exists", lambda login: False)
    assert guard.is_mapped("nobody-4f2a@users.noreply.github.com", "") is False


def test_upstream_compare_answers_when_the_checkout_has_no_upstream_ref(monkeypatch):
    # CI checks out origin only, so the answer comes from the upstream compare endpoint: behind_by 0
    # means the base commit is already in upstream main.
    guard = _load_contributor_guard()
    monkeypatch.setattr(guard, "_upstream_ref", lambda: None)
    monkeypatch.setenv("GITHUB_TOKEN", "token")
    seen: dict[str, str] = {}

    class Response:
        def __init__(self, body): self._body = body
        def __enter__(self): return self
        def __exit__(self, *exc): return False
        def read(self): return json.dumps(self._body).encode()

    def fake(request, timeout=None):
        seen["url"] = request.full_url
        return Response({"behind_by": 0})

    monkeypatch.setattr(guard.urllib.request, "urlopen", fake)
    assert guard.in_upstream_main("a" * 40) is True
    assert "NousResearch/hermes-agent/compare/" in seen["url"]
    monkeypatch.setattr(guard.urllib.request, "urlopen", lambda request, timeout=None: Response({"behind_by": 3}))
    assert guard.in_upstream_main("a" * 40) is False


def test_an_unreadable_upstream_answer_is_retried_once_and_never_fails_the_pr(monkeypatch):
    # "not in upstream" and "could not ask" are different answers: the second one is retried once and
    # then reported as unverified, because a network blip is not the PR's fault.
    guard = _load_contributor_guard()
    monkeypatch.setattr(guard, "_upstream_ref", lambda: None)
    monkeypatch.setattr(guard, "RETRY_DELAY_SECONDS", 0)
    monkeypatch.setenv("GITHUB_TOKEN", "token")
    calls = {"n": 0}

    def unreachable(request, timeout=None):
        calls["n"] += 1
        raise OSError("network down")

    monkeypatch.setattr(guard.urllib.request, "urlopen", unreachable)
    assert guard.upstream_status("a" * 40) is None
    assert calls["n"] == 2, "asked twice, then reported unverified"


def test_id_noreply_never_probes_the_api(monkeypatch):
    guard = _load_contributor_guard()

    def _unexpected(login):
        raise AssertionError(f"id+login form must not probe the API: {login}")

    monkeypatch.setattr(guard, "_login_exists", _unexpected)
    assert guard.is_mapped("12+c@users.noreply.github.com", "") is True


def test_login_probe_without_a_token_stays_closed(monkeypatch):
    guard = _load_contributor_guard()
    monkeypatch.delenv("GITHUB_TOKEN", raising=False)
    monkeypatch.delenv("GH_TOKEN", raising=False)
    guard._login_exists_cache.clear()
    assert guard._login_exists("roborick") is False


def test_bare_noreply_commit_without_a_token_still_fails_the_step(repo, step):
    # An upstream ref that does not hold the commit makes it a definite "not upstream", so the bare
    # noreply address with no token to verify it stays a finding rather than an unverified skip.
    _upstream_at_origin_main(repo)
    commit(repo, {"u": "1"}, author=("Rob Orick", "roborick@users.noreply.github.com"))
    failed = step.run(repo, "check_contributor_emails.py", GITHUB_TOKEN="", GH_TOKEN="")
    assert failed.returncode == 1, failed.stdout
    assert "roborick@users.noreply.github.com" in failed.stdout


def test_supply_chain_scan_flags_payload_lines_but_not_lockfiles(repo, step):
    base = git(repo, "rev-parse", "HEAD").strip()
    # Built from pieces: the scanner reads this PR's own added lines, so no line here may match it.
    decode, run = "base64." + "b64decode", "subprocess." + "run("
    payload = f"exec({decode}(blob))\n"
    head = commit(repo, {"uv.lock": payload, "ok.py": "print(1)\n"})
    shas = {"_HERMES_PR_BASE_SHA": base, "_HERMES_PR_HEAD_SHA": head}
    assert step.run(repo, "scan_supply_chain.py", "patterns", **shas).returncode == 0
    assert step.outputs()["found"] == "false"

    head = commit(repo, {"evil.py": payload + run + "['sh', '-c', " + "chr" + "(65)])\n"})
    step.output.unlink()
    assert step.run(repo, "scan_supply_chain.py", "patterns", _HERMES_PR_BASE_SHA=base,
                    _HERMES_PR_HEAD_SHA=head).returncode == 0
    assert step.outputs()["found"] == "true"
    report = (step.runner_temp / "supply-chain-findings.md").read_text(encoding="utf-8")
    assert "base64 decode + exec/eval combo" in report
    assert "subprocess with encoded/obfuscated command" in report


def _stale_base_pr(repo: Path, pr_files: dict[str, str | bytes]) -> dict[str, str]:
    """A PR rebased past its event base: main gained a payload line after ``base.sha`` was recorded."""
    stale = git(repo, "rev-parse", "HEAD").strip()
    decode = "base64." + "b64decode"
    main_tip = commit(repo, {"tests/fixture.py": f"exec({decode}(blob))\n"})
    git(repo, "update-ref", "refs/remotes/origin/main", main_tip)
    git(repo, "checkout", "-q", "-b", "pr")
    head = commit(repo, pr_files)
    _merge_ref_checkout(repo, "pr")
    return {"_HERMES_PR_BASE_SHA": stale, "_HERMES_PR_HEAD_SHA": head, "BASE_REF": "main",
            "GITHUB_SHA": git(repo, "rev-parse", "HEAD").strip()}


@pytest.mark.parametrize(("pr_files", "found"), [({"ok.py": "print(1)\n"}, "false"),
                                                 ({"evil.py": "exec(base64." + "b64decode(x))\n"}, "true")])
def test_supply_chain_scan_diffs_from_the_verified_merge_parent_not_a_stale_event_base(
        repo, step, pr_files, found):
    env = _stale_base_pr(repo, pr_files)
    assert step.run(repo, "scan_supply_chain.py", "patterns", **env).returncode == 0
    assert step.outputs()["found"] == found


def test_supply_chain_scan_keeps_the_event_base_when_the_merge_parent_is_unverified(repo, step):
    env = _stale_base_pr(repo, {"ok.py": "print(1)\n"})
    merge, head, main_tip = env["GITHUB_SHA"], env["_HERMES_PR_HEAD_SHA"], git(repo, "rev-parse", "HEAD^1").strip()
    unverified = [
        {"GITHUB_SHA": ""},                       # not the event's synthetic merge
        {"GITHUB_SHA": head},                     # merge sha from another event
        {"_HERMES_PR_HEAD_SHA": main_tip},        # second parent is not the exact event head
        {"BASE_REF": ""},                         # no base branch to check the first parent against
        {"BASE_REF": "release"},                  # first parent is not on that branch
    ]
    for override in unverified:
        step.output.unlink(missing_ok=True)
        assert step.run(repo, "scan_supply_chain.py", "patterns", **{**env, **override}).returncode == 0
        assert step.outputs()["found"] == "true", override

    # A contributor head that is itself a merge: its parents are never trusted, even as HEAD.
    git(repo, "checkout", "-q", "-b", "side", main_tip)
    side = commit(repo, {"side.py": "x = 1\n"})
    git(repo, "checkout", "-q", "-b", "contrib", head)
    git(repo, "merge", "-q", "--no-ff", "-m", "m", side)
    contrib = git(repo, "rev-parse", "HEAD").strip()
    step.output.unlink(missing_ok=True)
    assert step.run(repo, "scan_supply_chain.py", "patterns", **{**env, "GITHUB_SHA": contrib,
                    "_HERMES_PR_HEAD_SHA": contrib}).returncode == 0
    assert step.outputs()["found"] == "true"
    assert merge != contrib and git(repo, "rev-parse", "HEAD^2").strip() == side


@pytest.mark.parametrize("scan", ["patterns", "dependency-bounds"])
def test_supply_chain_scans_fail_when_the_pr_diff_cannot_be_computed(repo, step, scan):
    """An unavailable event base with no trusted merge must fail the guard, never scan an empty diff."""
    head = commit(repo, {"evil.py": "exec(base64." + "b64decode(x))\n", "pyproject.toml": '"a>=1"\n'})
    failed = step.run(repo, "scan_supply_chain.py", scan, _HERMES_PR_BASE_SHA="d" * 40,
                      _HERMES_PR_HEAD_SHA=head)
    assert failed.returncode == 1, failed.stdout
    assert "::error::git diff" in failed.stdout
    assert "found" not in step.outputs()


def _scan_pr(repo: Path, step: Step, base: str, files: dict[str, str]) -> str:
    """Commit ``files`` on a fresh branch off ``base`` and return the patterns scan's verdict."""
    git(repo, "checkout", "-q", "--detach", base)
    head = commit(repo, files)
    step.output.unlink(missing_ok=True)
    assert step.run(repo, "scan_supply_chain.py", "patterns", _HERMES_PR_BASE_SHA=base,
                    _HERMES_PR_HEAD_SHA=head).returncode == 0
    return step.outputs()["found"]


def _module_with_payload() -> tuple[str, str]:
    """A module that already holds a payload-shaped line, and a different payload line."""
    decode = "base64." + "b64decode"
    body = "".join(f"def f{i}():\n    return {i}\n\n" for i in range(20))
    return body + f"code = exec({decode}(blob))\n", f"x = eval({decode}(other))\n"


FORWARD = "from new.pkg.mod import *  # moved to new/pkg/mod.py\n"


def test_supply_chain_scan_passes_a_moved_file_whose_old_path_keeps_a_forwarding_file(repo, step):
    module, _ = _module_with_payload()
    base = commit(repo, {"pkg/mod.py": module})
    assert _scan_pr(repo, step, base, {"new/pkg/mod.py": module, "pkg/mod.py": FORWARD}) == "false"


def test_supply_chain_scan_passes_a_move_into_a_folder_git_quotes(repo, step):
    module, _ = _module_with_payload()
    base = commit(repo, {"pkg/mod.py": module})
    assert _scan_pr(repo, step, base, {"n\u00e9w/pkg/mod.py": module, "pkg/mod.py": FORWARD}) == "false"


def test_supply_chain_scan_flags_a_payload_line_added_to_a_moved_or_new_file(repo, step):
    module, new_payload = _module_with_payload()
    base = commit(repo, {"pkg/mod.py": module})
    assert _scan_pr(repo, step, base, {"new/pkg/mod.py": module + new_payload,
                                       "pkg/mod.py": FORWARD}) == "true"
    assert "x = eval(" in (step.runner_temp / "supply-chain-findings.md").read_text(encoding="utf-8")
    assert _scan_pr(repo, step, base, {"fresh.py": new_payload}) == "true"


def test_supply_chain_scan_flags_a_payload_line_copied_from_a_file_that_keeps_it(repo, step):
    module, _ = _module_with_payload()
    base = commit(repo, {"pkg/mod.py": module})
    copied = {"elsewhere/run.py": module, "pkg/mod.py": module + "# touched\n"}
    assert _scan_pr(repo, step, base, copied) == "true"
    assert "code = exec(" in (step.runner_temp / "supply-chain-findings.md").read_text(encoding="utf-8")


def test_supply_chain_scan_flags_the_second_copy_of_a_moved_file(repo, step):
    module, _ = _module_with_payload()
    base = commit(repo, {"pkg/mod.py": module})
    twice = {"new/a/mod.py": module, "new/b/mod.py": module, "pkg/mod.py": FORWARD}
    assert _scan_pr(repo, step, base, twice) == "true"


def test_supply_chain_scan_flags_a_payload_line_taken_from_a_file_of_another_name(repo, step):
    module, _ = _module_with_payload()
    payload = module.splitlines(keepends=True)[-1]
    base = commit(repo, {"tests/fixture.py": module, "pkg/run.py": "x = 1\n"})
    taken = {"tests/fixture.py": module.removesuffix(payload), "pkg/run.py": "x = 1\n" + payload}
    assert _scan_pr(repo, step, base, taken) == "true"


def test_supply_chain_scan_passes_git_rename_with_new_basename(repo, step):
    module, new_payload = _module_with_payload()
    base = commit(repo, {"pkg/file_ops.py": module})
    git(repo, "checkout", "-q", "--detach", base)
    git(repo, "mv", "pkg/file_ops.py", "pkg/ops.py")
    git(repo, "commit", "-q", "-m", "rename with new basename")
    head = git(repo, "rev-parse", "HEAD").strip()
    step.output.unlink(missing_ok=True)
    assert step.run(repo, "scan_supply_chain.py", "patterns", _HERMES_PR_BASE_SHA=base,
                    _HERMES_PR_HEAD_SHA=head).returncode == 0
    assert step.outputs()["found"] == "false"

    # Adding a brand-new payload line inside the renamed file still triggers.
    (repo / "pkg/ops.py").write_text(module + new_payload, encoding="utf-8")
    git(repo, "add", "pkg/ops.py")
    git(repo, "commit", "-q", "-m", "add payload to renamed file")
    head2 = git(repo, "rev-parse", "HEAD").strip()
    step.output.unlink(missing_ok=True)
    assert step.run(repo, "scan_supply_chain.py", "patterns", _HERMES_PR_BASE_SHA=base,
                    _HERMES_PR_HEAD_SHA=head2).returncode == 0
    assert step.outputs()["found"] == "true"


def test_dependency_bounds_report_lists_only_floor_only_specs(repo, step):
    base = commit(repo, {"pyproject.toml": 'deps = [\n  "old>=1",\n]\n'})
    head = commit(repo, {"pyproject.toml": 'deps = [\n  "old>=1",\n  "bounded>=2,<3", "loose>=2.1",\n]\n'})
    assert step.run(repo, "scan_supply_chain.py", "dependency-bounds", _HERMES_PR_BASE_SHA=base,
                    _HERMES_PR_HEAD_SHA=head).returncode == 0
    assert step.outputs()["found"] == "true"
    report = (step.runner_temp / "supply-chain-unbounded.txt").read_text(encoding="utf-8")
    assert report == '"loose>=2.1"\n'


def test_emit_publishes_the_report_only_when_the_flag_is_true(repo, step):
    (step.runner_temp / "supply-chain-unbounded.txt").write_text('"loose>=2.1"\n', encoding="utf-8")
    step.run(repo, "review_status.py", "emit", "dependency-bounds", FOUND="false")
    assert step.review_status() == []

    step.output.unlink()
    step.run(repo, "review_status.py", "emit", "dependency-bounds", FOUND="true")
    [status] = step.review_status()
    assert status["results"][0]["detail"] == '"loose>=2.1"\n'


def test_merge_concatenates_the_supply_chain_statuses_and_skips_malformed_ones(repo, step):
    one = json.dumps([{"source": "supply chain", "results": []}])
    step.run(repo, "review_status.py", "merge", "supply-chain", "SCAN", "DEPS", "BAD",
             SCAN=one, DEPS=one, BAD="{not json")
    assert step.artifact("supply-chain") == [{"source": "supply chain", "results": []}] * 2
    assert not step.output.exists() or step.output.read_text() == ""


FAKE_CHECK = """#!/bin/sh
plan=$(cat "$PLAN"); printf %s "${plan#?}" > "$PLAN"
case "$plan" in
  o*) echo "Resolved 300 packages"; exit 0;;
  s*) echo "error: The lockfile at uv.lock needs to be updated"; exit 1;;
  n*) echo "error: Request failed after 3 retries"; exit 2;;
  h*) echo "Resolving dependencies"; exec sleep 30;;
esac
"""


def _fake_check(tmp_path: Path, plan: str) -> dict[str, str]:
    """A ``python`` on PATH whose successive ``--check-lock`` runs follow ``plan`` (o/s/n)."""
    bin_dir = tmp_path / "bin"
    bin_dir.mkdir()
    (bin_dir / "python").write_text(FAKE_CHECK, encoding="utf-8")
    (bin_dir / "python").chmod(0o755)
    (tmp_path / "plan").write_text(plan, encoding="utf-8")
    return {"PATH": f"{bin_dir}{os.pathsep}{os.environ['PATH']}", "PLAN": str(tmp_path / "plan")}


@pytest.mark.platforms("posix")
@pytest.mark.parametrize("plan,code,title", [
    ("o", 0, None),
    ("s", 1, "uv.lock out of sync"),
])
def test_uv_lock_verdict_and_review_status(repo, step, tmp_path, plan, code, title):
    result = step.run(repo, "verify_uv_lock.py", **_fake_check(tmp_path, plan))
    assert result.returncode == code, result.stdout
    statuses = step.artifact("uv-lockfile")
    assert [s["results"][0]["title"] for s in statuses] == ([title] if title else [])
    stale_summary = step.summary.exists() and "out of sync" in step.summary.read_text(encoding="utf-8")
    assert stale_summary == (plan == "s")


@pytest.mark.platforms("posix")
@pytest.mark.parametrize("plan,verdict,sleeps", [
    ("no", "in-sync", [5]),
    ("ns", "stale", [5]),
    ("nnn", "unreachable", [5, 15]),
    ("nh", "timed-out", [5]),
])
def test_uv_lock_retries_only_registry_failures(tmp_path, monkeypatch, capsys, plan, verdict, sleeps):
    sys.path.insert(0, str(SCRIPTS.parents[1]))
    from scripts.ci import verify_uv_lock

    for key, value in _fake_check(tmp_path, plan).items():
        monkeypatch.setenv(key, value)
    slept: list[float] = []
    assert verify_uv_lock.verify(tmp_path / "log", sleep=slept.append, timeout=2) == verdict
    assert slept == sleeps
    out = capsys.readouterr().out
    assert out.count("::warning::") == len(sleeps)
    if verdict == "timed-out":
        assert "Resolving dependencies" in out  # the stopped attempt's log is still shown


def test_pr_head_counts_a_head_that_only_the_last_fetch_brings_in(repo, tmp_path, monkeypatch):
    sys.path.insert(0, str(SCRIPTS.parents[1]))
    from scripts.ci import check_common_ancestor as guard

    remote = tmp_path / "remote"
    git(tmp_path, "clone", "-q", str(repo), str(remote))
    head = commit(remote, {"pr": "1"})
    git(repo, "remote", "add", "origin", str(remote))
    real_git, fetches = guard._git, []

    def flaky_git(*args: str) -> subprocess.CompletedProcess:
        if args[0] == "fetch":
            fetches.append(args)
            if len(fetches) < guard.FETCH_ATTEMPTS:
                return subprocess.CompletedProcess(("git", *args), 128, "", "transient")
        return real_git(*args)

    for key in [k for k in os.environ if k.startswith("GIT_")]:
        monkeypatch.delenv(key)
    monkeypatch.chdir(repo)
    monkeypatch.setattr(guard, "_git", flaky_git)
    monkeypatch.setattr(guard.time, "sleep", lambda _s: None)
    monkeypatch.setenv("_HERMES_PR_HEAD_SHA", head)
    assert guard.pr_head() == head
    assert len(fetches) == guard.FETCH_ATTEMPTS
