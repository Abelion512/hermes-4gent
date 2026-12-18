"""The behind count is countable, and says why when it is not.

A compare of a long gap carries every commit and file, so its body outgrew the
2 MiB read: the truncated JSON failed to parse, the failure was swallowed as
"no answer", and the update check answered a bare -1 with no reason.
"""
import urllib.request

import pytest

from hermes_cli import source_check

MIB = 1024 * 1024


class _FakeResponse:
    def __init__(self, body: bytes) -> None:
        self._body = body

    def read(self, size: int | None = None) -> bytes:
        return self._body if size is None else self._body[:size]

    def __enter__(self) -> "_FakeResponse":
        return self

    def __exit__(self, *exc) -> bool:
        return False


def _checkout(repository: str | None) -> source_check._Checkout:
    return source_check._Checkout(
        "/tmp", "git", None, "a" * 40, "main",
        "https://github.com/Abelion512/hermes-4gent.git", repository,
    )


def test_a_body_over_the_read_cap_is_named_not_truncated(monkeypatch):
    body = b'{"ahead_by": 492, "padding": "' + b"x" * (2 * MIB) + b'"}'
    monkeypatch.setattr(urllib.request, "urlopen", lambda *a, **k: _FakeResponse(body))
    with pytest.raises(ValueError):
        source_check._request_with("https://api.github.com/x", "application/vnd.github+json", None)


def test_the_compare_path_reads_past_the_old_two_mib_cap(monkeypatch):
    body = b'{"ahead_by": 492}' + b" " * (2 * MIB)
    monkeypatch.setattr(urllib.request, "urlopen", lambda *a, **k: _FakeResponse(body))
    read = source_check._request_with(
        "https://api.github.com/x", "application/vnd.github+json", None,
        max_bytes=source_check._COMPARE_READ_LIMIT,
    )
    assert read.startswith('{"ahead_by": 492}')


def test_behind_carries_the_reason_when_it_cannot_count(monkeypatch):
    monkeypatch.setattr(source_check, "_commit_is_local", lambda *a, **k: False)

    assert source_check._behind_count(_checkout(None), "b" * 40) == (-1, [], "repository-unresolved")

    monkeypatch.setattr(source_check, "_github_compare", lambda *a, **k: None)
    assert source_check._behind_count(_checkout("Abelion512/hermes-4gent"), "b" * 40) == (-1, [], "compare-failed")

    payload = {"ahead_by": 492, "commits": [{"sha": "c" * 40, "commit": {"message": "fix: x"}}]}
    monkeypatch.setattr(source_check, "_github_compare", lambda *a, **k: payload)
    behind, commits, reason = source_check._behind_count(_checkout("Abelion512/hermes-4gent"), "b" * 40)
    assert (behind, reason) == (492, None) and len(commits) == 1
