"""The release-age gate `hermes pm update --bun` applies, with the registry faked out."""
from datetime import datetime, timedelta, timezone

import pytest

from pm.bun_release_age import EXCLUDE, immature, locked_packages, picks, published_at

LOCK = """{
  "lockfileVersion": 1,
  "workspaces": {"": {"name": "hermes"}},
  "packages": {
    "chalk": ["chalk@5.3.0", "", {}, "sha512-chalk"],
    "pele": ["pele@1.13.0", "", {}, "sha512-pele"],
    "@nous-research/ui": ["@nous-research/ui@0.19.2", "", {}, "sha512-ui"],
  }
}
"""


def test_locked_packages_reads_bun_text_format():
    assert locked_packages(LOCK) == {"chalk": "5.3.0", "pele": "1.13.0", "@nous-research/ui": "0.19.2"}


def test_locked_packages_rejects_a_lock_without_packages():
    with pytest.raises(ValueError):
        locked_packages('{"lockfileVersion": 1}')


def test_picks_are_the_versions_the_refresh_added_or_moved():
    before = LOCK
    after = LOCK.replace("chalk@5.3.0", "chalk@5.4.0").replace(
        '"pele": ["pele@1.13.0", "", {}, "sha512-pele"],\n', "")
    assert picks(before, after) == ["chalk@5.4.0"]


def test_an_unchanged_lock_has_no_picks():
    assert picks(LOCK, LOCK) == []


def registry(dates):
    """A publish-date lookup keyed by `name@version`, split the way the gate splits a pick."""
    return lambda name, version: dates[f"{name}@{version}"]


def test_immature_names_the_picks_inside_the_window():
    now = datetime(2026, 12, 25, tzinfo=timezone.utc)
    dates = {"fresh@1.0.0": now - timedelta(days=2), "old@1.0.0": now - timedelta(days=30)}
    assert immature(["fresh@1.0.0", "old@1.0.0"], fetch=registry(dates), now=now) == ["fresh@1.0.0"]


def test_the_window_is_fourteen_days():
    now = datetime(2026, 12, 25, tzinfo=timezone.utc)
    dates = {"a@1.0.0": now - timedelta(days=13), "b@1.0.0": now - timedelta(days=15)}
    assert immature(["a@1.0.0", "b@1.0.0"], fetch=registry(dates), now=now) == ["a@1.0.0"]


def test_exemptions_are_per_version():
    now = datetime(2026, 12, 25, tzinfo=timezone.utc)
    fresh = lambda name, version: now - timedelta(days=1)
    assert immature(["pele@1.13.0"], fetch=fresh, now=now) == []
    assert immature(["pele@1.14.0"], fetch=fresh, now=now) == ["pele@1.14.0"]
    assert all("@" in entry for entry in EXCLUDE)


def test_a_registry_that_cannot_answer_does_not_block_the_update():
    def boom(name, version):
        raise OSError("registry unreachable")

    now = datetime(2026, 12, 25, tzinfo=timezone.utc)
    assert immature(["chalk@5.4.0"], fetch=boom, now=now) == []


def test_published_at_reads_the_registry_time_map(monkeypatch):
    class Response:
        def __enter__(self):
            return self

        def __exit__(self, *exc):
            return False

        def read(self):
            return b'{"time": {"1.0.0": "2026-12-20T10:00:00.000Z"}}'

    monkeypatch.setattr("pm.bun_release_age.urllib.request.urlopen", lambda url, timeout: Response())
    assert published_at("chalk", "1.0.0") == datetime(2026, 12, 20, 10, 0, tzinfo=timezone.utc)
