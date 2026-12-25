"""A merge on GitHub moves the branch tip, not this checkout.

The status cache is keyed on local facts (HEAD, origin, branch), so nothing it can see changes
when a pull request is merged on the remote: the badge kept reporting the previous count until
the 24-hour TTL ran out. The cached branch answer is re-read against the branch tip instead.
"""
from tests.hermes_cli.test_source_check import installation  # shared pytest fixture

TIP = "/repos/fixture/fork/commits/main"


def _check(root, home, **kw):
    from hermes_cli.source_check import check_for_updates

    return check_for_updates(install_root=root, home=home, **kw)


def test_a_merge_on_the_remote_is_not_served_from_the_cache(request, monkeypatch):
    from hermes_cli import source_check

    # The shared fixture is imported, not declared here: asking for it as a parameter would
    # shadow that import (F811), so it is resolved by name instead.
    shared = request.getfixturevalue("installation")

    root, _linked, home, _base, head, responses, requests, _git = shared
    clock = [1000000.0]
    monkeypatch.setattr(source_check.time, "time", lambda: clock[0])
    responses[TIP] = (200, head)
    assert _check(root, home)["behind"] == 0

    merged = "b" * 40
    responses[TIP] = (200, merged)
    responses[f"/repos/fixture/fork/compare/{head}...{merged}"] = (200, {"ahead_by": 2, "commits": []})

    clock[0] += source_check._UPDATE_CHECK_REVALIDATE_SECONDS - 1
    assert _check(root, home)["behind"] == 0, "inside the window the cached answer stands"
    assert requests.count(TIP) == 1

    clock[0] += 2
    status = _check(root, home)
    assert status["behind"] == 2
    assert status["targetSha"] == merged
    assert status["updateAvailable"] is True
    assert requests.count(TIP) >= 2, "the tip is asked again, then the count is recomputed"


def test_an_unreadable_branch_tip_keeps_the_cached_answer(request, monkeypatch):
    from hermes_cli import source_check

    # The shared fixture is imported, not declared here: asking for it as a parameter would
    # shadow that import (F811), so it is resolved by name instead.
    shared = request.getfixturevalue("installation")

    root, _linked, home, _base, head, responses, _requests, _git = shared
    clock = [1000000.0]
    monkeypatch.setattr(source_check.time, "time", lambda: clock[0])
    responses[TIP] = (200, head)
    assert _check(root, home)["behind"] == 0

    responses[TIP] = (503, {})
    clock[0] += source_check._UPDATE_CHECK_REVALIDATE_SECONDS + 1
    status = _check(root, home)
    assert status["behind"] == 0
    assert "error" not in status


def test_force_still_recomputes_a_revalidated_cache(request, monkeypatch):
    from hermes_cli import source_check

    # The shared fixture is imported, not declared here: asking for it as a parameter would
    # shadow that import (F811), so it is resolved by name instead.
    shared = request.getfixturevalue("installation")

    root, _linked, home, _base, head, responses, _requests, _git = shared
    clock = [1000000.0]
    monkeypatch.setattr(source_check.time, "time", lambda: clock[0])
    responses[TIP] = (200, head)
    assert _check(root, home)["behind"] == 0

    merged = "c" * 40
    responses[TIP] = (200, merged)
    responses[f"/repos/fixture/fork/compare/{head}...{merged}"] = (200, {"ahead_by": 1, "commits": []})
    assert _check(root, home, force=True)["behind"] == 1
