"""Behaviour tests for scripts/ci/stronsium_fixer.py.

The fixer reverts a head commit only when that commit is its own attempt. The trailer alone is text
anyone can copy into a commit, so the committer has to agree as well; these tests pin both halves,
the pull request number the trailer names, and the note a pull request gets when the fixer takes its
own patch back.
"""

from __future__ import annotations

import pytest

from scripts.ci import stronsium_fixer

PR = 88


def _trailer(pr: int = PR) -> str:
    return (
        f"fix: address the finding in #{pr}\n\n"
        "Stronsium fixer: something failed\n\n"
        f"Stronsium-Fixer-Attempt: {pr}"
    )


def _commit(message: str, email: str) -> dict:
    return {"commit": {"message": message, "committer": {"email": email}}}


def _serve(monkeypatch: pytest.MonkeyPatch, commit: dict) -> None:
    monkeypatch.setattr(stronsium_fixer, "api", lambda path, token: commit)


def test_own_fix_is_ours_when_the_trailer_and_the_committer_agree(monkeypatch: pytest.MonkeyPatch) -> None:
    _serve(monkeypatch, _commit(_trailer(), stronsium_fixer.FIXER_COMMITTER_EMAIL))

    assert stronsium_fixer.is_own_fix("Abelion512/hermes-4gent", PR, "abc123", "token") is True


def test_a_copied_trailer_from_another_author_is_not_ours(monkeypatch: pytest.MonkeyPatch) -> None:
    _serve(monkeypatch, _commit(_trailer(), "belbelion@users.noreply.github.com"))

    assert stronsium_fixer.is_own_fix("Abelion512/hermes-4gent", PR, "abc123", "token") is False


def test_a_trailer_for_another_pull_request_is_not_ours(monkeypatch: pytest.MonkeyPatch) -> None:
    _serve(monkeypatch, _commit(_trailer(PR - 1), stronsium_fixer.FIXER_COMMITTER_EMAIL))

    assert stronsium_fixer.is_own_fix("Abelion512/hermes-4gent", PR, "abc123", "token") is False


def test_a_longer_attempt_number_is_not_a_prefix_match(monkeypatch: pytest.MonkeyPatch) -> None:
    _serve(monkeypatch, _commit(_trailer(PR * 10), stronsium_fixer.FIXER_COMMITTER_EMAIL))

    assert stronsium_fixer.is_own_fix("Abelion512/hermes-4gent", PR, "abc123", "token") is False


def test_no_head_sha_never_reads_the_api(monkeypatch: pytest.MonkeyPatch) -> None:
    def explode(path: str, token: str) -> dict:
        raise AssertionError("the API must not be read without a head commit")

    monkeypatch.setattr(stronsium_fixer, "api", explode)

    assert stronsium_fixer.is_own_fix("Abelion512/hermes-4gent", PR, "", "token") is False


def test_revert_note_names_the_commit_and_who_has_to_act() -> None:
    finding = stronsium_fixer.Finding(
        repo="Abelion512/hermes-4gent",
        pr=PR,
        event="workflow_run",
        comment_id="1",
        body="body",
        path="src/app.py",
        line=1,
        head_ref="branch",
        base_ref="main",
        head_sha="abcdef123456",
    )

    note = stronsium_fixer.revert_note(finding)

    assert "abcdef123" in note
    assert "penulis PR" in note