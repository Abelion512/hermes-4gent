"""Credentials the exact-name classifier misses stay masked on the dashboard's config record.

``_is_secret_config_key`` matches exact names and suffixes, so a key like ``db_passphrase`` or
``session_cookie`` is a credential it does not recognise. The broader path rule covers those, and a
credential stored as a list of literals is covered too, while a whole-value ``${VAR}`` template and
a numeric knob that merely mentions a secret stay readable so the form can round-trip them.
"""
import pytest

from hermes_cli.web_routers.config_env import _redact_literal_secrets

MASK = "__hermes_redacted__"


@pytest.mark.parametrize("key", ["db_passphrase", "session_cookie", "token_value"])
def test_a_credential_named_only_by_the_path_rule_is_masked(key):
    assert _redact_literal_secrets({key: "hunter2"}) == {key: MASK}


def test_a_nested_credential_is_masked():
    out = _redact_literal_secrets({"gateway": {"session_cookie": "abc123"}})
    assert out == {"gateway": {"session_cookie": MASK}}


def test_a_credential_stored_as_a_list_of_literals_is_masked():
    assert _redact_literal_secrets({"api_keys": ["k1", "k2"]}) == {"api_keys": [MASK, MASK]}


def test_a_whole_value_env_reference_stays_verbatim():
    assert _redact_literal_secrets({"db_passphrase": "${DB_PASS}"}) == {"db_passphrase": "${DB_PASS}"}


def test_a_numeric_knob_that_mentions_a_secret_stays_readable():
    assert _redact_literal_secrets({"min_secret_chars": 8}) == {"min_secret_chars": 8}


def test_a_non_secret_list_is_left_alone():
    assert _redact_literal_secrets({"hotkeys": ["a", "b"]}) == {"hotkeys": ["a", "b"]}
