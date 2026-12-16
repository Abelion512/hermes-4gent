"""Gateway identity: a local gateway is named only when it says its own name."""

import pytest

from hermes_cli import gateway_identity

LOCAL_V1 = "http://localhost:20128/v1"


@pytest.fixture(autouse=True)
def _clear_cache():
    gateway_identity.clear_cache()
    yield
    gateway_identity.clear_cache()


def _manifest(monkeypatch, payload, *, seen=None):
    def _read(origin, timeout):
        if seen is not None:
            seen.append(origin)
        return payload

    monkeypatch.setattr(gateway_identity, "_read_manifest", _read)


def _brand(base_url):
    return gateway_identity.detect_gateway_brand(base_url)


def test_9router_manifest_is_named(monkeypatch):
    _manifest(
        monkeypatch,
        {"name": "9Router - AI Infrastructure Management", "short_name": "9Router"},
    )
    assert _brand(LOCAL_V1) == "9Router"


def test_omniroute_manifest_is_named(monkeypatch):
    _manifest(monkeypatch, {"name": "OmniRoute AI Gateway", "short_name": "OmniRoute"})
    assert _brand("http://127.0.0.1:20128/v1") == "OmniRoute"


def test_short_name_wins_over_a_renamed_instance(monkeypatch):
    # OmniRoute's dashboard title follows a user-set instance name; the manifest's
    # short_name is the hardcoded product name.
    _manifest(monkeypatch, {"name": "Abelion Gateway", "short_name": "OmniRoute"})
    assert _brand("http://localhost:20128") == "OmniRoute"


def test_a_port_alone_names_nothing(monkeypatch):
    seen = []
    _manifest(monkeypatch, {"name": "Some Other Router"}, seen=seen)
    assert _brand(LOCAL_V1) is None
    # It did ask; the answer simply names neither product.
    assert seen == ["http://localhost:20128"]


def test_public_endpoints_are_never_probed(monkeypatch):
    seen = []
    _manifest(monkeypatch, {"short_name": "9Router"}, seen=seen)
    assert _brand("https://api.example.com/v1") is None
    assert seen == []


def test_unreachable_endpoint_stays_unnamed(monkeypatch):
    def _boom(origin, timeout):
        raise OSError("connection refused")

    monkeypatch.setattr(gateway_identity, "_read_manifest", _boom)
    assert _brand(LOCAL_V1) is None


def test_verdict_is_cached_per_base_url(monkeypatch):
    seen = []

    def _read(origin, timeout):
        seen.append(origin)
        return {"short_name": "9Router"}

    monkeypatch.setattr(gateway_identity, "_read_manifest", _read)
    assert _brand(LOCAL_V1) == "9Router"
    assert _brand(LOCAL_V1) == "9Router"
    assert seen == ["http://localhost:20128"]
    # A different base_url is a different endpoint, so it is asked afresh.
    assert _brand("http://localhost:20129/v1") == "9Router"
    assert seen == ["http://localhost:20128", "http://localhost:20129"]


def test_origin_drops_path_and_credentials():
    assert (
        gateway_identity._origin_of("http://user:pw@localhost:20128/v1")
        == "http://localhost:20128"
    )
    assert gateway_identity._origin_of("localhost:20128/v1") == "http://localhost:20128"
    assert gateway_identity._origin_of("ftp://localhost/x") is None


def test_auto_provider_name_uses_the_detected_brand(monkeypatch):
    from hermes_cli import main_provider_setup

    brand = lambda *a, **k: "9Router"  # noqa: E731
    monkeypatch.setattr(gateway_identity, "detect_gateway_brand", brand)
    assert (
        main_provider_setup._auto_provider_name(LOCAL_V1) == "9Router (localhost:20128)"
    )


def test_auto_provider_name_stays_neutral_when_detection_fails(monkeypatch):
    from hermes_cli import main_provider_setup

    brand = lambda *a, **k: None  # noqa: E731
    monkeypatch.setattr(gateway_identity, "detect_gateway_brand", brand)
    assert (
        main_provider_setup._auto_provider_name(LOCAL_V1) == "Local (localhost:20128)"
    )


def test_gateway_label_matches_the_setup_default(monkeypatch):
    monkeypatch.setattr(gateway_identity, "detect_gateway_brand", lambda *a, **k: "9Router")
    assert (
        gateway_identity.gateway_label("http://localhost:20128/v1")
        == "9Router (localhost:20128)"
    )
    monkeypatch.setattr(gateway_identity, "detect_gateway_brand", lambda *a, **k: None)
    assert gateway_identity.gateway_label("http://localhost:20128/v1") is None


def test_relabelled_row_keeps_the_stored_identity():
    """A row that shows a detected label must still answer to its stored name and id."""
    from hermes_cli.inventory import _apply_row_aliases
    from hermes_cli.providers import resolve_custom_provider

    stored = "Local (localhost:20128)"
    entry = {"name": stored, "base_url": "http://localhost:20128/v1"}
    row = {
        "slug": "local-(localhost:20128)",
        "name": "9Router (localhost:20128)",
        "config_name": stored,
        "is_user_defined": True,
    }
    _apply_row_aliases([row])

    # Every spelling the entry has ever been stored under still matches the row.
    assert "custom:local-(localhost:20128)" in row["aliases"]
    assert "local-(localhost:20128)" in row["aliases"]

    # The saved selection keeps resolving to the same provider, with the same id.
    resolved = resolve_custom_provider("custom:local-(localhost:20128)", [entry])
    assert resolved is not None
    assert resolved.slug == "custom:local-(localhost:20128)"
