"""The dashboard's two per-request builds are cached, and each cache lets go when its inputs move.

/api/config/schema rebuilt the merged schema and /api/env rebuilt the provider catalog on every
request; on a slow host that is what the page waits on. Both are kept now, so these tests pin the
hit and the two ways a stale answer must not survive: an explicit invalidation (plugin
enable/disable, a saved config) and a changed provider universe.
"""

from __future__ import annotations

import pytest

from hermes_cli import provider_catalog as catalog_mod
from hermes_cli import web_server_config as web_config


@pytest.fixture(autouse=True)
def _clean_caches():
    catalog_mod.invalidate_provider_catalog_cache()
    web_config.invalidate_web_config_caches()
    yield
    catalog_mod.invalidate_provider_catalog_cache()
    web_config.invalidate_web_config_caches()


def test_provider_catalog_builds_once(monkeypatch):
    builds: list[int] = []
    real = catalog_mod._build_provider_catalog

    def counted():
        builds.append(1)
        return real()

    monkeypatch.setattr(catalog_mod, '_build_provider_catalog', counted)
    first = catalog_mod.provider_catalog()
    second = catalog_mod.provider_catalog()

    assert len(builds) == 1
    assert [d.slug for d in first] == [d.slug for d in second]
    assert first  # a catalog that built nothing would pass the counter check vacuously


def test_provider_catalog_invalidation_rebuilds(monkeypatch):
    builds: list[int] = []
    real = catalog_mod._build_provider_catalog

    def counted():
        builds.append(1)
        return real()

    monkeypatch.setattr(catalog_mod, '_build_provider_catalog', counted)
    catalog_mod.provider_catalog()
    catalog_mod.invalidate_provider_catalog_cache()
    catalog_mod.provider_catalog()

    assert len(builds) == 2


def test_provider_catalog_follows_a_changed_universe(monkeypatch):
    builds: list[int] = []
    real = catalog_mod._build_provider_catalog

    def counted():
        builds.append(1)
        return real()

    monkeypatch.setattr(catalog_mod, '_build_provider_catalog', counted)
    tags = iter([('one',), ('one',), ('two',)])
    monkeypatch.setattr(catalog_mod, '_provider_universe_tag', lambda: next(tags))

    catalog_mod.provider_catalog()  # tag ('one',) — builds
    catalog_mod.provider_catalog()  # tag ('one',) — cached
    catalog_mod.provider_catalog()  # tag ('two',) — a plugin changed the universe

    assert len(builds) == 2


def test_schema_builds_once_and_lets_go_on_invalidation(monkeypatch):
    builds: list[int] = []
    real = web_config._build_schema_with_dynamic_provider_options

    def counted():
        builds.append(1)
        return real()

    monkeypatch.setattr(web_config, '_build_schema_with_dynamic_provider_options', counted)
    first = web_config._schema_with_dynamic_provider_options()
    second = web_config._schema_with_dynamic_provider_options()

    assert len(builds) == 1
    assert first and set(first) == set(second)

    web_config.invalidate_web_config_caches()
    web_config._schema_with_dynamic_provider_options()

    assert len(builds) == 2


def test_schema_cache_is_not_the_cached_mapping():
    """A caller that edits its response must not reach the entry every later request reads."""
    first = web_config._schema_with_dynamic_provider_options()
    key = next(iter(first))
    first[key] = {'options': ['tampered']}

    second = web_config._schema_with_dynamic_provider_options()

    assert second[key] != {'options': ['tampered']}


def test_invalidation_clears_the_catalog_too():
    catalog_mod.provider_catalog()
    assert catalog_mod._catalog_cache is not None

    web_config.invalidate_web_config_caches()

    assert catalog_mod._catalog_cache is None
