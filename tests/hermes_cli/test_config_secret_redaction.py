"""GET /api/config never carries a credential, and a save that leaves a field alone keeps it.

Found by measuring on the device, not from a report: the webapp's own config payload returned
``dashboard.basic_auth.password`` and ``dashboard.basic_auth.secret`` in plain text to any logged-in
session, so a session cookie was enough to read the dashboard's basic-auth password.
"""

from __future__ import annotations

import pytest

import hermes_cli.config as config_mod
from hermes_cli.web_server_config import REDACTED_SECRET, redact_config_secrets, restore_redacted_secrets

_CONFIG = """dashboard:
  basic_auth:
    username: abelion
    password: hunter2-plaintext
    password_hash: scrypt$16384$8$1$c2FsdA==$aGFzaA==
    secret: session-signing-key-do-not-leak
    session_ttl_seconds: 43200
providers:
  demo:
    api_key: sk-live-do-not-leak
    token_ttl_seconds: 900
mcp_servers:
  demo:
    env:
      DEMO_TOKEN: mcp-token-do-not-leak
display:
  language: en
"""

_SECRETS = (
    "hunter2-plaintext",
    "scrypt$16384$8$1$c2FsdA==$aGFzaA==",
    "session-signing-key-do-not-leak",
    "sk-live-do-not-leak",
    "mcp-token-do-not-leak",
)


@pytest.fixture
def client(tmp_path, monkeypatch):
    from starlette.testclient import TestClient
    from tui_gateway import server
    from hermes_cli.web_server import _SESSION_HEADER_NAME, _SESSION_TOKEN, app

    monkeypatch.setenv("HERMES_HOME", str(tmp_path))
    monkeypatch.setattr(server, "_hermes_home", tmp_path)
    server._cfg_cache = server._cfg_sig = server._cfg_path = None
    config_mod._LOAD_CONFIG_CACHE.clear()
    config_mod._RAW_CONFIG_CACHE.clear()
    (tmp_path / "config.yaml").write_text(_CONFIG, encoding="utf-8")
    c = TestClient(app, raise_server_exceptions=False)
    c.headers[_SESSION_HEADER_NAME] = _SESSION_TOKEN
    yield c, tmp_path / "config.yaml"
    server._cfg_cache = server._cfg_sig = server._cfg_path = None


def test_get_config_carries_no_credential(client):
    c, _path = client
    response = c.get("/api/config")

    assert response.status_code == 200, response.text
    for secret in _SECRETS:
        assert secret not in response.text, f"{secret} leaked through GET /api/config"

    body = response.json()
    basic = body["dashboard"]["basic_auth"]
    assert basic["username"] == "abelion", "a non-secret field stays readable"
    assert basic["password"] == REDACTED_SECRET
    assert basic["password_hash"] == REDACTED_SECRET
    assert basic["secret"] == REDACTED_SECRET
    assert basic["session_ttl_seconds"] == 43200, "a numeric knob that mentions a secret is not masked"
    assert body["providers"]["demo"]["api_key"] == REDACTED_SECRET
    assert body["providers"]["demo"]["token_ttl_seconds"] == 900


def test_put_that_leaves_the_field_alone_keeps_the_stored_value(client):
    c, path = client
    body = c.get("/api/config").json()
    # The form was loaded and saved without touching the credentials: the payload still carries the
    # sentinel for them.
    body["display"]["language"] = "id"

    assert c.put("/api/config", json={"config": body}).status_code == 200

    written = path.read_text(encoding="utf-8")
    assert "hunter2-plaintext" in written, "the stored password must survive a save that did not touch it"
    assert "session-signing-key-do-not-leak" in written
    assert "sk-live-do-not-leak" in written
    assert REDACTED_SECRET not in written, "the sentinel must never reach disk"
    assert "language: id" in written


def test_put_with_a_new_value_changes_it(client):
    c, path = client
    body = c.get("/api/config").json()
    body["dashboard"]["basic_auth"]["password"] = "a-brand-new-password"

    assert c.put("/api/config", json={"config": body}).status_code == 200

    written = path.read_text(encoding="utf-8")
    assert "a-brand-new-password" in written
    assert "hunter2-plaintext" not in written, "the old password is replaced, not kept beside the new one"
    # The fields the form did not touch are untouched.
    assert "session-signing-key-do-not-leak" in written


def test_redaction_walks_lists_and_keeps_empty_values_empty():
    config = {
        "providers": [{"name": "a", "api_key": "sk-1"}, {"name": "b", "api_key": ""}],
        "agent": {"name": "hermes"},
    }

    redacted = redact_config_secrets(config)

    assert redacted["providers"][0]["api_key"] == REDACTED_SECRET
    assert redacted["providers"][1]["api_key"] == "", "an unset field still reads as unset"
    assert redacted["agent"]["name"] == "hermes"
    assert config["providers"][0]["api_key"] == "sk-1", "the caller's dict is not modified"


def test_restore_drops_a_sentinel_with_nothing_behind_it():
    incoming = {"dashboard": {"basic_auth": {"password": REDACTED_SECRET}}}

    restored = restore_redacted_secrets(incoming, {})

    assert restored == {"dashboard": {"basic_auth": {}}}, (
        "with no stored value the key is dropped, so the merge keeps whatever disk has"
    )
