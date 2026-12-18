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


def test_the_stamp_asks_the_config_backend_for_the_config_version(monkeypatch):
    """config.yaml's stamp comes from the backend that serves it, never a direct stat.

    A non-file backend keeps its user layer somewhere this process cannot stat, so a direct
    ``stat()`` would both miss its changes and bypass the reader gate.
    """
    from hermes_cli import config_backend

    monkeypatch.setattr(
        config_backend, "config_version_or_none", lambda path: ("backend-version", str(path)))

    stamp = web_config._schema_cache_stamp()

    assert stamp is not None
    assert any("backend-version" in part for part in stamp), stamp


def test_web_server_config_passes_the_config_reader_gate():
    """The regression this guards: a direct ``stat()`` of config.yaml in the schema stamp.

    ``scripts/check_config_yaml_readers.py`` is the repo gate CI runs as ``config-readers``; it
    failed on main because the stamp stat-ed ``home/config.yaml`` directly.
    """
    import sys
    from pathlib import Path

    repo = Path(__file__).resolve().parents[2]
    sys.path.insert(0, str(repo / "scripts"))
    try:
        import check_config_yaml_readers as guard
    finally:
        sys.path.pop(0)

    rc, output = guard.run_check(["hermes_cli/web_server_config.py"])

    assert rc == 0, output
