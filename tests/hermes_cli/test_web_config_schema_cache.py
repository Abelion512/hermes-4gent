"""The schema cache hands out a copy, its stamp follows the managed overlay, and the boot warm-up
cannot abort startup.

Three properties the review of the schema cache asked for: a caller editing its response must not
reach the cached entries, the managed overlay is part of what the stamp vouches for, and a config
backend that is unavailable at boot skips the warm-up instead of killing the server (the first real
read still reports it).
"""

from __future__ import annotations

import pytest

from hermes_cli import web_server_config as web_config


@pytest.fixture(autouse=True)
def _clean_cache():
    web_config._SCHEMA_CACHE.clear()
    yield
    web_config._SCHEMA_CACHE.clear()


def test_a_caller_editing_a_nested_entry_cannot_reach_the_cache():
    first = web_config._schema_with_dynamic_provider_options()
    options = first['context.engine']['options']
    options.append('poisoned-by-a-caller')

    second = web_config._schema_with_dynamic_provider_options()

    assert 'poisoned-by-a-caller' not in second['context.engine']['options']


def test_the_stamp_covers_the_managed_overlay(tmp_path, monkeypatch):
    from hermes_cli import managed_scope

    monkeypatch.setattr(managed_scope, 'get_managed_dir', lambda: tmp_path)
    before = web_config._schema_cache_stamp()

    (tmp_path / 'config.yaml').write_text('model:\n  provider: pinned\n', encoding='utf-8')
    after = web_config._schema_cache_stamp()

    assert before != after
    assert any(str(tmp_path / 'config.yaml') in part for part in after)


def test_the_boot_warm_up_survives_an_unavailable_config_backend(monkeypatch):
    from hermes_cli import config as config_mod
    from hermes_cli.config_backend import ConfigBackendUnavailable
    from hermes_cli.web_server_lifecycle import _warm_gateway_module

    def unavailable():
        raise ConfigBackendUnavailable('no backend for this home')

    monkeypatch.setattr(config_mod, 'load_config', unavailable)
    # A SystemExit subclass escaping here would take the whole gateway down.
    _warm_gateway_module()
