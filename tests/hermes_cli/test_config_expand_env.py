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
    from hermes_cli.web_server_config import REDACTED_SECRET
    # Main's credential redaction (#170) masks a token-shaped value before it reaches the wire, so the
    # payload carries either the unresolved template or the sentinel — never the expanded secret.
    assert body["mcp_servers"]["demo"]["env"]["DEMO_TOKEN"] in ("${MY_SECRET}", REDACTED_SECRET)
