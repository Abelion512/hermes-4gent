"""`expand_env=False`: a dashboard read keeps `${VAR}` templates verbatim.

The dashboard must never turn a hand-written `api_key: ${MY_KEY}` into the credential itself, so
`load_config(expand_env=False)` returns the template unresolved while the default read expands it.
These tests pin both halves, and pin that an unexpanded read cannot poison the expanded cache.
"""

import pytest

import hermes_cli.config as config_mod

_SECRET = "sk-or-v1-do-not-leak-9f2b"

_CONFIG = """mcp_servers:
  demo:
    command: run-demo
    env:
      DEMO_TOKEN: ${MY_SECRET}
providers:
  demo_provider:
    api_key: ${MY_SECRET}
"""


@pytest.fixture
def home(tmp_path, monkeypatch):
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setenv("MY_SECRET", _SECRET)
    config_mod._LOAD_CONFIG_CACHE.clear()
    config_mod._RAW_CONFIG_CACHE.clear()
    config_mod._LAST_EXPANDED_CONFIG_BY_PATH.clear()
    config_mod._LAST_UNEXPANDED_CONFIG_BY_PATH.clear()
    (tmp_path / "config.yaml").write_text(_CONFIG, encoding="utf-8")
    yield tmp_path
    config_mod._LOAD_CONFIG_CACHE.clear()
    config_mod._RAW_CONFIG_CACHE.clear()
    config_mod._LAST_EXPANDED_CONFIG_BY_PATH.clear()
    config_mod._LAST_UNEXPANDED_CONFIG_BY_PATH.clear()


def test_default_read_expands_the_template(home):
    cfg = config_mod.load_config()
    assert cfg["mcp_servers"]["demo"]["env"]["DEMO_TOKEN"] == _SECRET


def test_no_expand_read_keeps_the_template(home):
    cfg = config_mod.load_config(expand_env=False)
    assert cfg["mcp_servers"]["demo"]["env"]["DEMO_TOKEN"] == "${MY_SECRET}"
    assert cfg["providers"]["demo_provider"]["api_key"] == "${MY_SECRET}"


def test_no_expand_read_does_not_poison_the_expanded_cache(home):
    assert config_mod.load_config(expand_env=False)["providers"]["demo_provider"]["api_key"] == "${MY_SECRET}"
    # The expanded read after it still resolves: the unexpanded dict never entered _LOAD_CONFIG_CACHE.
    assert config_mod.load_config()["providers"]["demo_provider"]["api_key"] == _SECRET
    assert config_mod.load_config(expand_env=False)["providers"]["demo_provider"]["api_key"] == "${MY_SECRET}"


def test_no_expand_read_is_not_cached_under_the_expanded_last_good_map(home):
    config_mod.load_config(expand_env=False)
    assert str(home / "config.yaml") not in config_mod._LAST_EXPANDED_CONFIG_BY_PATH
    config_mod.load_config()
    assert str(home / "config.yaml") in config_mod._LAST_EXPANDED_CONFIG_BY_PATH


def test_config_store_read_forwards_the_flag(home):
    from hermes_cli.config_store import ConfigLayer, ConfigStore

    store = ConfigStore.active()
    assert store.read(ConfigLayer.MERGED, expand_env=False)["providers"]["demo_provider"]["api_key"] == "${MY_SECRET}"
    assert store.read(ConfigLayer.MERGED)["providers"]["demo_provider"]["api_key"] == _SECRET


def test_api_config_payload_never_carries_the_expanded_secret(home):
    from starlette.testclient import TestClient
    from tui_gateway import server
    from hermes_cli.web_server import _SESSION_HEADER_NAME, _SESSION_TOKEN, app

    server._hermes_home = home
    server._cfg_cache = server._cfg_sig = server._cfg_path = None
    client = TestClient(app, raise_server_exceptions=False)
    client.headers[_SESSION_HEADER_NAME] = _SESSION_TOKEN

    response = client.get("/api/config")
    assert response.status_code == 200, response.text
    payload = response.text
    assert _SECRET not in payload
    body = response.json()
    assert body["mcp_servers"]["demo"]["env"]["DEMO_TOKEN"] == "${MY_SECRET}"


def test_absent_file_unexpanded_read_is_empty_tombstone(tmp_path, monkeypatch):
    """No config.yaml: the unexpanded read takes the same has_user handling as the expanded
    one — an ``EmptyConfigRead`` result and a ``None`` tombstone, never a stored defaults dict
    the last-known-good fallback could later serve as if it were the user's config."""
    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    config_mod._LOAD_CONFIG_CACHE.clear()
    config_mod._LAST_EXPANDED_CONFIG_BY_PATH.clear()
    config_mod._LAST_UNEXPANDED_CONFIG_BY_PATH.clear()
    try:
        cfg = config_mod.load_config(expand_env=False)
        assert isinstance(cfg, config_mod.EmptyConfigRead)
        key = str(tmp_path / "config.yaml")
        assert config_mod._LAST_UNEXPANDED_CONFIG_BY_PATH[key] is None
        assert key not in config_mod._LAST_EXPANDED_CONFIG_BY_PATH

        cfg_expanded = config_mod.load_config()
        assert isinstance(cfg_expanded, config_mod.EmptyConfigRead)
        assert config_mod._LAST_EXPANDED_CONFIG_BY_PATH[key] is None
    finally:
        config_mod._LOAD_CONFIG_CACHE.clear()
        config_mod._LAST_EXPANDED_CONFIG_BY_PATH.clear()
        config_mod._LAST_UNEXPANDED_CONFIG_BY_PATH.clear()


def test_unexpanded_fallback_reaches_backup_when_only_expanded_map_populated(home, monkeypatch):
    """The backup-vs-tombstone decision keys on the read's own map: an unexpanded failure
    with only the expanded last-good populated must still fall back to the newest backup
    (templates intact), not serve defaults."""
    import hermes_cli.config_backups as backups

    path = home / "config.yaml"
    key = str(path)
    config_mod._LAST_EXPANDED_CONFIG_BY_PATH[key] = {"agent": {"max_turns": 1}}
    monkeypatch.setattr(backups, "load_newest_good_backup", lambda _p: {
        "agent": {"max_turns": 7},
        "providers": {"demo_provider": {"api_key": "${MY_SECRET}"}},
    })

    result = config_mod._last_known_good_fallback(
        path, key, None, ValueError("boom"), expand_env=False)

    assert result["agent"]["max_turns"] == 7
    assert result["providers"]["demo_provider"]["api_key"] == "${MY_SECRET}"


def test_unexpanded_fallback_prefers_own_last_good_over_backup(home, monkeypatch):
    """An unexpanded last-good already in hand wins: the backup is not consulted (and cannot
    overwrite it with older bytes), even when the expanded map was never populated."""
    import hermes_cli.config_backups as backups

    path = home / "config.yaml"
    key = str(path)
    config_mod._LAST_UNEXPANDED_CONFIG_BY_PATH[key] = {"agent": {"max_turns": 99}}

    def _boom(_p):
        raise AssertionError("backup must not be consulted")

    monkeypatch.setattr(backups, "load_newest_good_backup", _boom)

    result = config_mod._last_known_good_fallback(
        path, key, None, ValueError("boom"), expand_env=False)

    assert result["agent"]["max_turns"] == 99
