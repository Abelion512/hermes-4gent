"""The provider-universe tag is reused for a moment instead of re-walked per request.

``provider_catalog()`` runs on every ``/api/env`` request, and it re-derived the universe tag each
time — ``providers.list_providers()`` → the bound home layer's plugin-directory stats. On a slow
host that walk sat on the hot path of a route that only reads a file. The tag is now reused for
``_UNIVERSE_TAG_TTL_SECONDS``, and ``invalidate_provider_catalog_cache()`` still drops it at once.
"""

from __future__ import annotations

from types import SimpleNamespace

import pytest

import hermes_cli.provider_catalog as catalog
import providers as providers_mod


@pytest.fixture
def counted_universe(monkeypatch):
    """Count every universe walk the catalog does."""
    calls: list[int] = []
    real = providers_mod.list_providers

    def _counting():
        calls.append(1)
        return real()

    monkeypatch.setattr(providers_mod, "list_providers", _counting)
    catalog.invalidate_provider_catalog_cache()
    yield calls
    catalog.invalidate_provider_catalog_cache()


def test_repeat_catalog_reads_do_not_re_walk_the_universe(counted_universe):
    first = catalog.provider_catalog()
    walks_after_first = len(counted_universe)
    assert walks_after_first >= 1

    for _ in range(5):
        catalog.provider_catalog()
    assert len(counted_universe) == walks_after_first, (
        "every /api/env request re-walked the provider universe")
    assert first == catalog.provider_catalog(), "the cached catalog changed shape"


def test_invalidation_drops_the_tag_immediately(counted_universe):
    catalog.provider_catalog()
    catalog.provider_catalog()
    walks = len(counted_universe)

    catalog.invalidate_provider_catalog_cache()
    catalog.provider_catalog()
    assert len(counted_universe) > walks, "invalidate_provider_catalog_cache() left a stale tag"


def test_tag_is_recomputed_once_the_ttl_lapses(counted_universe):
    catalog.provider_catalog()
    catalog.provider_catalog()
    walks = len(counted_universe)

    stamp, generation, tag = catalog._universe_tag_cache
    catalog._universe_tag_cache = (stamp - catalog._UNIVERSE_TAG_TTL_SECONDS - 1.0, generation, tag)
    catalog.provider_catalog()
    assert len(counted_universe) > walks, "an expired tag was never re-walked"


def test_a_moved_universe_changes_the_tag(counted_universe, monkeypatch):
    before = catalog._provider_universe_tag()
    real = providers_mod.list_providers
    monkeypatch.setattr(
        providers_mod, "list_providers",
        lambda: list(real()) + [SimpleNamespace(name="zz-fake-provider")])

    catalog.invalidate_provider_catalog_cache()
    after = catalog._provider_universe_tag()
    assert after != before, "a provider that appeared while the server ran kept the old tag"
    assert "zz-fake-provider" in after[1]
