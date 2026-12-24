"""scripts/ci/upstream_identity.py on real temp git repos: who may author a commit, in whose order.

The gate asks four questions in order: is this upstream's owner or a member, is this one of upstream's
collaborators, is this one of the four accounts, and does upstream really contain this commit. The
first two come from GitHub's author_association; the last from upstream's refs.
"""

from __future__ import annotations

import json
import os
import subprocess
import sys
import urllib.error
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[2] / "scripts" / "ci"
sys.path.insert(0, str(SCRIPTS))

TEKNIUM = "127238744+teknium1@users.noreply.github.com"
RANKS = SCRIPTS / "commit_author_ranks.json"


def _env(name: str, email: str) -> dict[str, str]:
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1", GIT_AUTHOR_NAME=name,
               GIT_AUTHOR_EMAIL=email, GIT_COMMITTER_NAME=name, GIT_COMMITTER_EMAIL=email)
    return env


def git(repo: Path, *args: str, author: tuple[str, str] = ("Upstream Person", "up@example.com")) -> str:
    return subprocess.run(["git", *args], cwd=repo, env=_env(*author), capture_output=True, text=True,
                          encoding="utf-8", check=True, stdin=subprocess.DEVNULL, timeout=60).stdout


def commit(repo: Path, files: dict[str, str], message: str = "c",
           author: tuple[str, str] = ("Upstream Person", "up@example.com")) -> str:
    for rel, content in files.items():
        path = repo / rel
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(content, encoding="utf-8")
    git(repo, "add", "-A")
    git(repo, "commit", "-q", "--allow-empty", "-m", message, author=author)
    return git(repo, "rev-parse", "HEAD").strip()


@pytest.fixture
def upstream(tmp_path: Path) -> dict:
    """Upstream's own repo: main, and a branch called fix/foo that carries a contributor's commit."""
    work = tmp_path / "upstream-work"
    work.mkdir()
    git(work, "init", "-q", "-b", "main")
    on_main = commit(work, {"README": "x\n"}, "root", author=("Teknium", TEKNIUM))
    git(work, "checkout", "-q", "-b", "fix/foo")
    on_branch = commit(work, {"foo": "1\n"}, "fix(foo): theirs")
    git(work, "checkout", "-q", "main")
    bare = tmp_path / "upstream.git"
    git(tmp_path, "clone", "-q", "--bare", str(work), str(bare))
    return {"url": bare.as_uri(), "main": on_main, "branch": on_branch}


def one(sha: str, name: str, email: str, message: str = "c",
        committer: tuple[str, str] = ("Abelion512", "agen.salva@gmail.com"),
        login: str = "", committer_login: str = "") -> dict:
    """A commit shaped like the API returns it: the git identity nested under `commit`."""
    return {"sha": sha,
            "author": {"login": login} if login else None,
            "committer": {"login": committer_login} if committer_login else None,
            "commit": {"message": message,
                       "author": {"name": name, "email": email, "date": "2026-12-21T00:00:00Z"},
                       "committer": {"name": committer[0], "email": committer[1], "date": "2026-12-21T00:00:00Z"}}}


class Associations:
    """A stand-in for the live lookup: the association each login has upstream."""

    def __init__(self, values: dict[str, str] | None = None):
        self.values = {k.lower(): v for k, v in (values or {}).items()}
        self.asked: list[str] = []
        self.notes: list[str] = []

    def __call__(self, login: str) -> str:
        self.asked.append(login)
        return self.values.get((login or "").lower(), "")


def verdict_of(upstream, commits, association, tmp_path, fork_branch: str = "") -> dict:
    from upstream_identity import decide, load_ranks

    return decide(commits, load_ranks(RANKS), fork_branch, upstream["url"], tmp_path / "scratch", association)


def test_rank_1_a_member_passes_without_asking_upstream_refs(upstream, tmp_path):
    commit_row = one("a" * 40, "Upstream Person", "up@example.com", login="upstream-person")
    verdict = verdict_of(upstream, [commit_row], Associations({"upstream-person": "MEMBER"}), tmp_path)
    assert verdict["violations"] == []
    assert verdict["upstream_own"][0]["rank"] == "rank1"


def test_rank_1_the_owner_passes(upstream, tmp_path):
    commit_row = one("a" * 41, "Owner", "owner@example.com", login="owner")
    verdict = verdict_of(upstream, [commit_row], Associations({"owner": "OWNER"}), tmp_path)
    assert verdict["violations"] == []


def test_rank_2_a_collaborator_passes(upstream, tmp_path):
    """teknium1's own case: COLLABORATOR upstream, and a copy of his commit has a new SHA."""
    commit_row = one("b" * 40, "Teknium", TEKNIUM, login="teknium1")
    verdict = verdict_of(upstream, [commit_row], Associations({"teknium1": "COLLABORATOR"}), tmp_path)
    assert verdict["violations"] == []
    assert verdict["upstream_own"][0]["rank"] == "rank2"


def test_rank_4_a_contributor_passes_when_upstream_contains_the_commit(upstream, tmp_path):
    """CONTRIBUTOR, and the fork calls the branch upstream/merge-foo where upstream calls it fix/foo."""
    commit_row = one(upstream["branch"], "Upstream Person", "up@example.com", login="upstream-person")
    verdict = verdict_of(upstream, [commit_row], Associations({"upstream-person": "CONTRIBUTOR"}),
                         tmp_path, fork_branch="upstream/merge-foo")
    assert verdict["violations"] == []
    assert verdict["upstream_own"][0]["rank"] == "contributor"
    assert "fix/foo" in verdict["branches"]


def test_rank_4_a_contributor_fails_when_upstream_does_not_contain_the_commit(upstream, tmp_path):
    commit_row = one("c" * 40, "Upstream Person", "up@example.com", login="upstream-person")
    verdict = verdict_of(upstream, [commit_row], Associations({"upstream-person": "CONTRIBUTOR"}), tmp_path)
    assert len(verdict["violations"]) == 1
    assert "association CONTRIBUTOR" in verdict["violations"][0]["reason"]


def test_rank_4_none_with_a_stranger_commit_fails(upstream, tmp_path):
    commit_row = one("d" * 40, "Someone Else", "else@example.com", login="someone")
    verdict = verdict_of(upstream, [commit_row], Associations({"someone": "NONE"}), tmp_path)
    assert len(verdict["violations"]) == 1


def test_rank_4_an_unknown_author_with_no_upstream_commit_is_red(upstream, tmp_path):
    """Fail-closed: an author nobody can place, and a SHA upstream does not have, is red."""
    commit_row = one("e" * 40, "Nobody Known", "nobody@example.com")
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)
    assert len(verdict["violations"]) == 1
    assert "association none" in verdict["violations"][0]["reason"]


def test_an_unreadable_association_is_neither_a_pass_nor_a_violation(upstream, tmp_path):
    """A 429 on the lookup says nothing about the commit: the verdict is "could not verify"."""
    def refused(path):
        raise urllib.error.HTTPError(path, 429, "rate limited", None, None)

    from upstream_identity import Associations as LiveAssociations

    association = LiveAssociations(refused)
    commit_row = one("c" * 41, "Unreadable", "unreadable@example.com", login="unreadable")
    verdict = verdict_of(upstream, [commit_row], association, tmp_path)
    assert association.unreadable == {"unreadable"}
    assert verdict["notes"]
    assert verdict["violations"] == [], "an unread field must not accuse anyone"
    assert [item["field"] for item in verdict["unverifiable"]] == ["author"]


def test_the_platform_identity_may_not_author_a_commit(upstream, tmp_path):
    """The hole that let two commits through: agent@instinct.com was an alias of a rank 3 account."""
    commit_row = one("7" * 40, "Instinct Agent", "agent@instinct.com")
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)
    assert [item["field"] for item in verdict["violations"]] == ["author"]
    assert verdict["violations"][0]["reason"].startswith("denied identity")


def test_the_platform_identity_may_not_commit_either(upstream, tmp_path):
    commit_row = one("8" * 40, "Abelion512", "agen.salva@gmail.com",
                     committer=("Instinct Agent", "agent@instinct.com"))
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)
    assert [item["field"] for item in verdict["violations"]] == ["committer"]
    assert verdict["violations"][0]["reason"].startswith("denied identity")


@pytest.mark.parametrize("email", ["agent@instinct.com", "agent@instinct.local", "instinct@local"])
def test_the_denied_identity_wins_over_an_alias(upstream, tmp_path, email):
    """Re-adding the address as an alias must not reopen the hole: the deny list is read first."""
    ranks = json.loads(RANKS.read_text(encoding="utf-8"))
    ranks["rank3_aliases"][email] = "Abelion512"
    patched = tmp_path / "ranks.json"
    patched.write_text(json.dumps(ranks), encoding="utf-8")

    from upstream_identity import decide, load_ranks

    commit_row = one("9" * 40, "Instinct Agent", email)
    verdict = decide([commit_row], load_ranks(patched), "", upstream["url"], tmp_path / "scratch", Associations({}))
    assert [item["field"] for item in verdict["violations"]] == ["author"]
    assert verdict["violations"][0]["reason"].startswith("denied identity")


def test_rank_3_an_account_holder_passes(upstream, tmp_path):
    commit_row = one("f" * 40, "Abelion512", "agen.salva@gmail.com")
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)
    assert verdict["violations"] == []


def test_an_account_holder_claiming_upstream_work_is_red(upstream, tmp_path):
    """The negative case: upstream's commit, this account's name, and a trailer admitting it."""
    message = f"fix(foo): theirs\n\n(cherry picked from commit {upstream['branch']})"
    commit_row = one("1" * 40, "Abelion512", "agen.salva@gmail.com", message)
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path, fork_branch="upstream/merge-foo")
    assert "claims upstream commit" in verdict["violations"][0]["reason"]


def test_a_commit_upstream_contains_is_not_judged_by_its_committer(upstream, tmp_path):
    """Upstream's own commit, committed by an upstream contributor who is rank 4.

    The SHA is upstream's, so the committer field cannot have been rewritten here: judging it would
    accuse upstream of its own commit, which is what turned a clean merge red.
    """
    commit_row = one(upstream["main"], "Upstream Person", "up@example.com", login="upstream-person",
                     committer=("kshitij", "82637225+kshitijk4poor@users.noreply.github.com"))
    verdict = verdict_of(upstream, [commit_row], Associations({"upstream-person": "CONTRIBUTOR"}), tmp_path)
    assert verdict["violations"] == []
    assert verdict["upstream_own"]


def test_a_committer_outside_the_accounts_is_red(upstream, tmp_path):
    commit_row = one("2" * 40, "Abelion512", "agen.salva@gmail.com",
                     committer=("Somebody", "somebody@example.com"))
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)
    assert verdict["violations"][0]["field"] == "committer"


def test_githubs_web_flow_committer_passes(upstream, tmp_path):
    commit_row = one("3" * 40, "Abelion512", "agen.salva@gmail.com", committer=("GitHub", "noreply@github.com"),
                     committer_login="web-flow")
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)
    assert verdict["violations"] == []


def test_a_named_bot_passes(upstream, tmp_path):
    commit_row = one("4" * 40, "dependabot[bot]", "49699333+dependabot[bot]@users.noreply.github.com",
                     login="dependabot[bot]")
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)
    assert verdict["violations"] == []


def test_an_unreadable_committer_association_is_could_not_verify(upstream, tmp_path):
    """The author passes on rank 3; the committer's lookup fails, so the committer is not judged."""
    def refused(path):
        raise urllib.error.HTTPError(path, 503, "server error", None, None)

    commit_row = one("5" * 40, "Abelion512", "agen.salva@gmail.com",
                     committer=("Somebody", "123+somebody@users.noreply.github.com"))
    from upstream_identity import Associations as LiveAssociations

    verdict = verdict_of(upstream, [commit_row], LiveAssociations(refused), tmp_path)
    assert verdict["violations"] == []
    assert [item["field"] for item in verdict["unverifiable"]] == ["committer"]


def test_a_read_field_still_decides_when_another_field_could_not_be_read(upstream, tmp_path):
    """One unreadable login does not excuse a stranger whose own lookup answered."""
    def refused(path):
        raise urllib.error.HTTPError(path, 429, "rate limited", None, None)

    readable = one("6" * 40, "Abelion512", "agen.salva@gmail.com")
    unreadable = one("7" * 40, "Unreadable", "unreadable@example.com", login="unreadable")
    from upstream_identity import Associations as LiveAssociations

    verdict = verdict_of(upstream, [readable, unreadable], LiveAssociations(refused), tmp_path)
    assert verdict["violations"] == []
    assert len(verdict["unverifiable"]) == 1


def test_branch_candidates_strip_the_fork_prefix_and_match_the_tail():
    from upstream_identity import branch_candidates

    assert branch_candidates("upstream/foo", ["foo", "bar"]) == ["foo"]
    assert branch_candidates("upstream/merge-responses-quota-deadlines",
                             ["main", "fix/responses-quota-deadlines"]) == ["fix/responses-quota-deadlines"]
    assert branch_candidates("upstream/foo", ["bar"]) == []
    assert branch_candidates("", ["foo"]) == []


def test_the_data_file_holds_only_what_cannot_be_read_live():
    """The four accounts and the bots; no maintainer list, no commit counts, no rank 4 names."""
    ranks = json.loads(RANKS.read_text(encoding="utf-8"))
    assert set(ranks["rank3_accounts"]) == {"agen.salva@gmail.com", "chrysler2530@gmail.com",
                                            "ihsanuddin20250200128@sibermu.ac.id",
                                            "ihsanuddin151@sma.belajar.id"}
    assert "rank1_maintainers" not in ranks and "rank2_collaborators" not in ranks
    assert ranks["rank1_2_source"] and ranks["rank4_rule"] and ranks["rank3_evidence"]
    # The platform's own identity is denied, never an alias of one of the four accounts.
    assert set(ranks["denied_identities"]) == {"agent@instinct.com", "agent@instinct.local", "instinct@local"}
    assert not set(ranks["denied_identities"]) & set(ranks["rank3_aliases"])
    assert "teknium1" not in json.dumps(ranks), "no maintainer may be hardcoded: author_association decides"


def test_the_script_runs_offline_without_association_lookups(upstream, tmp_path):
    """The workflow's shape: the JSON files, the fetch, and no API call at all."""
    row = one("6" * 40, "Abelion512", "agen.salva@gmail.com")
    (tmp_path / "commits.json").write_text(json.dumps([row]), encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
    result = subprocess.run(
        [sys.executable, str(SCRIPTS / "upstream_identity.py"),
         "--commits", str(tmp_path / "commits.json"), "--no-association",
         "--upstream-url", upstream["url"], "--workdir", str(tmp_path / "scratch"),
         "--out", str(tmp_path / "verdict.json")],
        cwd=tmp_path, env=env, capture_output=True, text=True, encoding="utf-8",
        stdin=subprocess.DEVNULL, timeout=120, check=False)
    assert result.returncode == 0, result.stdout + result.stderr
    assert json.loads((tmp_path / "verdict.json").read_text(encoding="utf-8"))["violations"] == []


def test_the_workflow_passes_only_flags_the_script_accepts():
    """The failure that turned #478 red: the workflow passed --repo before the script had it."""
    import re

    workflow = (Path(__file__).resolve().parents[2] / ".github" / "workflows" / "commit-identity.yml").read_text()
    call = workflow.split("python3 scripts/ci/upstream_identity.py", 1)[1].split("|| status=", 1)[0]
    used = set(re.findall(r"--[a-z][a-z-]+", call))
    helped = subprocess.run([sys.executable, str(SCRIPTS / "upstream_identity.py"), "--help"],
                            check=False, capture_output=True, text=True, encoding="utf-8", timeout=60).stdout
    accepted = set(re.findall(r"--[a-z][a-z-]+", helped))
    assert used <= accepted, f"the workflow passes {sorted(used - accepted)}, which the script does not take"
    # The other direction, for the flag whose absence is silent: upstream_identity.py builds its copy
    # Finder only when --repo is given, so a call that leaves it out turns the copy check off in CI
    # without failing anything. That is how it was off before this commit.
    assert "--repo" in used, "the call must pass --repo, or the copy check never runs in CI"
class CopyFinder:
    """A finder that already knows the answer, so the decision can be tested without the API."""

    notes: list[str] = []

    def __init__(self, found: dict | None = None, explode: bool = False):
        self.found = found
        self.explode = explode
        self.asked: list[str] = []

    def check_commit(self, sha: str, committed_at: str) -> dict | None:
        if self.explode:
            raise AssertionError("an upstream commit must never be sent to the copy check")
        self.asked.append(sha)
        return self.found


def test_an_unlabelled_copy_by_an_account_holder_is_red(upstream, tmp_path):
    """The case that started this: upstream's content, an account's name, and no trailer to check."""
    from upstream_identity import decide, load_ranks

    finder = CopyFinder({"copy_of": "9b79bda4bd9effc970c23af3c135eff1be8ce765", "file": "a.py",
                         "score": 1.0, "author": "Cestercian", "date": ""})
    row = one("7" * 40, "Abelion512", "agen.salva@gmail.com")
    verdict = decide([row], load_ranks(RANKS), "", upstream["url"], tmp_path / "scratch",
                     Associations({}), finder)
    assert len(verdict["violations"]) == 1
    assert "9b79bda4bd" in verdict["violations"][0]["reason"]


def test_a_collaborators_commit_is_never_sent_to_the_copy_check(upstream, tmp_path):
    from upstream_identity import decide, load_ranks

    row = one("8" * 40, "Teknium", TEKNIUM, login="teknium1")
    verdict = decide([row], load_ranks(RANKS), "", upstream["url"], tmp_path / "scratch",
                     Associations({"teknium1": "COLLABORATOR"}), CopyFinder(explode=True))
    assert verdict["violations"] == []


def test_a_commits_payload_the_script_cannot_read_exits_2_not_1(upstream, tmp_path):
    """A dict where a list belongs used to raise TypeError, print a traceback and exit 1 with empty
    stdout, which the workflow read as "no violations" and passed. Anything the script cannot decide
    is exit 2, which the workflow fails closed on."""
    (tmp_path / "commits.json").write_text(json.dumps({"sha": "7" * 40}), encoding="utf-8")
    env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
    env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
    result = subprocess.run(
        [sys.executable, str(SCRIPTS / "upstream_identity.py"),
         "--commits", str(tmp_path / "commits.json"), "--no-association",
         "--upstream-url", upstream["url"], "--workdir", str(tmp_path / "scratch"),
         "--out", str(tmp_path / "verdict.json")],
        cwd=tmp_path, env=env, capture_output=True, text=True, encoding="utf-8",
        stdin=subprocess.DEVNULL, timeout=120, check=False)
    assert result.returncode == 2, result.stdout + result.stderr
    assert "Traceback" not in result.stderr


def test_the_script_leaves_no_verdict_when_it_cannot_decide(upstream, tmp_path):
    """The workflow fails closed on a missing verdict, so a payload the script cannot read must leave
    none behind: no verdict file is the one signal that covers a crash, exit 2 and a truncated write."""
    for payload in ({"sha": "7" * 40}, [{"sha": "7" * 40, "commit": "x"}]):
        (tmp_path / "commits.json").write_text(json.dumps(payload), encoding="utf-8")
        verdict = tmp_path / "verdict.json"
        verdict.unlink(missing_ok=True)
        env = {k: v for k, v in os.environ.items() if not k.startswith("GIT_")}
        env.update(GIT_CONFIG_GLOBAL=os.devnull, GIT_CONFIG_NOSYSTEM="1")
        result = subprocess.run(
            [sys.executable, str(SCRIPTS / "upstream_identity.py"),
             "--commits", str(tmp_path / "commits.json"), "--no-association",
             "--upstream-url", upstream["url"], "--workdir", str(tmp_path / "scratch"),
             "--out", str(verdict)],
            cwd=tmp_path, env=env, capture_output=True, text=True, encoding="utf-8",
            stdin=subprocess.DEVNULL, timeout=120, check=False)
        assert result.returncode == 2, result.stdout + result.stderr
        assert "Traceback" not in result.stderr
        assert not verdict.exists(), "a run that could not decide must not leave a verdict"


def test_a_forged_bot_identity_is_red(upstream, tmp_path):
    """The dependabot address is public: copying it into user.name/user.email must not buy rank bot.

    That rank is accepted without any ref check, so the identity string alone used to be a way in.
    What decides is the account behind the field, and this commit is not upstream's.
    """
    commit_row = one("b" * 40, "dependabot[bot]",
                     "49699333+dependabot[bot]@users.noreply.github.com", login="someone-else")
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)

    assert [v["field"] for v in verdict["violations"]] == ["author"]
    assert "not one of the four allowed accounts" in verdict["violations"][0]["reason"]


def test_a_forged_bot_identity_with_no_login_at_all_is_red(upstream, tmp_path):
    commit_row = one("9" * 40, "dependabot[bot]", "49699333+dependabot[bot]@users.noreply.github.com")
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)

    assert [v["field"] for v in verdict["violations"]] == ["author"]


def test_a_forged_web_flow_committer_is_red(upstream, tmp_path):
    """`GitHub <noreply@github.com>` is as public as the bot addresses."""
    commit_row = one("7" * 40, "Abelion512", "agen.salva@gmail.com",
                     committer=("GitHub", "noreply@github.com"), committer_login="someone-else")
    verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)

    assert [v["field"] for v in verdict["violations"]] == ["committer"]


def test_a_genuine_bot_commit_still_passes(upstream, tmp_path):
    """The fix must not block the dependency bots it exists to allow."""
    for name, address, login in (
        ("dependabot[bot]", "49699333+dependabot[bot]@users.noreply.github.com", "dependabot[bot]"),
        ("github-actions[bot]", "41898282+github-actions[bot]@users.noreply.github.com", "github-actions[bot]"),
        ("renovate[bot]", "29139614+renovate[bot]@users.noreply.github.com", "renovate[bot]"),
    ):
        commit_row = one("8" * 40, name, address, login=login)
        verdict = verdict_of(upstream, [commit_row], Associations({}), tmp_path)
        assert verdict["violations"] == [], name
