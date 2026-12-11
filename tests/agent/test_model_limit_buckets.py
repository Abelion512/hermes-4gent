"""Behaviour contracts for the model-limit bucket registry (Task 1).

Pins precedence (pin > learned > catalog > seed > unknown), learned
decay at window expiry, active-bench honoring, corrupt/malformed
learned-state handling, secret-free persistence, and profile isolation.
"""

from __future__ import annotations

import hashlib
import json

from agent.model_limit_buckets import (
    LearnedEntry,
    classify_candidate,
    fingerprint_credential,
    infer_window_expiry,
    is_benched,
    learned_entry_id,
    learned_state_path,
    load_learned_state,
    make_bucket_id,
    make_bucket_key,
    save_learned_state,
)

NOW = 1_000_000.0
WEEK = 604800.0


def _key(**overrides):
    fields = {"provider": "prov", "model": "mod", "base_url": "https://api.example.com"}
    fields.update(overrides)
    return make_bucket_key(**fields)


def _learned(key, **overrides):
    fields = {
        "key": key,
        "label": "limited",
        "bench_scope": "per-model",
        "learned_at": NOW,
        "reset_at": None,
        "benched_until": None,
        "window_expires_at": NOW + WEEK,
    }
    fields.update(overrides)
    return LearnedEntry(**fields)


def test_pin_beats_learned_and_catalog():
    key = make_bucket_key("  ProV ", " Mod ", "HTTPS://API.EXAMPLE.COM/")
    assert key.provider == "prov"
    assert key.model == "Mod"
    assert key.base_url == "https://api.example.com"

    view = classify_candidate(
        key, pin="unlimited", learned=_learned(key), catalog_label="limited", now=NOW,
    )
    assert view.label == "unlimited"
    assert view.source == "pin"
    assert view.bucket_id == make_bucket_id("prov", "https://api.example.com", "")
    assert view.key == key


def test_learned_beats_catalog_zero_price_is_limited():
    key = _key()
    view = classify_candidate(
        key, learned=_learned(key, label="unlimited"), catalog_label="limited", now=NOW,
    )
    assert (view.label, view.source) == ("unlimited", "learned")

    catalog_view = classify_candidate(key, catalog_label="limited", now=NOW)
    assert (catalog_view.label, catalog_view.source) == ("limited", "catalog")


def test_no_headers_success_never_classifies_unlimited():
    key = _key()
    view = classify_candidate(key, now=NOW)
    assert (view.label, view.source) == ("unknown", "unknown")


def test_learned_unlimited_decays_at_window_expiry():
    key = _key()
    expires = NOW + WEEK
    learned = _learned(key, label="unlimited", window_expires_at=expires)

    fresh = classify_candidate(key, learned=learned, now=NOW)
    assert (fresh.label, fresh.source) == ("unlimited", "learned")

    decayed = classify_candidate(key, learned=learned, now=expires)
    assert decayed.label != "unlimited"
    assert (decayed.label, decayed.source) == ("unknown", "unknown")


def test_active_bench_honoured_despite_unlimited_pin():
    key = _key()
    benched_until = NOW + 3600.0
    learned = _learned(key, benched_until=benched_until)

    view = classify_candidate(key, pin="unlimited", learned=learned, now=NOW)
    assert view.label == "unlimited"
    assert view.source == "pin"
    assert view.benched_until == benched_until
    assert is_benched(view, NOW)
    assert not is_benched(view, benched_until)


def test_corrupt_state_file_discarded_and_rebuilt(tmp_path):
    path = tmp_path / "model_limit_buckets.json"
    path.write_text("{torn json", encoding="utf-8")
    assert load_learned_state(path) == {}

    key = _key()
    entry = _learned(key)
    entries = {learned_entry_id(key, entry.bench_scope): entry}
    save_learned_state(entries, path)
    assert load_learned_state(path) == entries


def test_malformed_entries_skipped_individually(tmp_path):
    path = tmp_path / "model_limit_buckets.json"
    good_key = _key()
    good = _learned(good_key)
    good_id = learned_entry_id(good_key, good.bench_scope)
    good_payload = {
        "provider": "prov",
        "model": "mod",
        "base_url": "https://api.example.com",
        "credential_fingerprint": "",
        "label": "limited",
        "bench_scope": "per-model",
        "learned_at": NOW,
        "reset_at": None,
        "benched_until": None,
        "window_expires_at": NOW + WEEK,
        "last_probed_at": None,
        "removed_from_discovery": False,
    }
    bad_label = dict(good_payload, label="free-ish")
    bad_learned_at = dict(good_payload, learned_at="recently")
    overlong = dict(good_payload, provider="p" * 300)
    payload = {
        "entries": {
            good_id: good_payload,
            "bad-label": bad_label,
            "bad-learned-at": bad_learned_at,
            "overlong-provider": overlong,
            "not-a-dict": 42,
        }
    }
    path.write_text(json.dumps(payload), encoding="utf-8")

    loaded = load_learned_state(path)
    assert loaded == {good_id: good}


def test_unhashable_label_and_scope_entries_skipped_sibling_survives(tmp_path):
    path = tmp_path / "model_limit_buckets.json"
    good_key = _key()
    good = _learned(good_key)
    good_id = learned_entry_id(good_key, good.bench_scope)
    good_payload = {
        "provider": "prov",
        "model": "mod",
        "base_url": "https://api.example.com",
        "credential_fingerprint": "",
        "label": "limited",
        "bench_scope": "per-model",
        "learned_at": NOW,
        "reset_at": None,
        "benched_until": None,
        "window_expires_at": NOW + WEEK,
        "last_probed_at": None,
        "removed_from_discovery": False,
    }
    payload = {
        "entries": {
            good_id: good_payload,
            "list-label": dict(good_payload, label=["limited"]),
            "dict-label": dict(good_payload, label={"value": "limited"}),
            "list-scope": dict(good_payload, bench_scope=["per-model"]),
            "dict-scope": dict(good_payload, bench_scope={"value": "per-model"}),
        }
    }
    path.write_text(json.dumps(payload), encoding="utf-8")

    assert load_learned_state(path) == {good_id: good}


def test_non_utf8_state_file_discarded(tmp_path):
    path = tmp_path / "model_limit_buckets.json"
    path.write_bytes(b"\xff\xfe{not utf-8")
    assert load_learned_state(path) == {}


def test_state_round_trip_and_no_raw_secret_in_file(tmp_path):
    assert fingerprint_credential("sk-test-secret") == hashlib.sha256(
        b"sk-test-secret"
    ).hexdigest()[:32]
    assert fingerprint_credential(None) == ""
    assert fingerprint_credential("") == ""

    key = _key(credential_fingerprint=fingerprint_credential("sk-test-secret"))
    entry = _learned(key, label="unknown")
    entries = {learned_entry_id(key, entry.bench_scope): entry}
    path = tmp_path / "model_limit_buckets.json"
    save_learned_state(entries, path)

    assert b"sk-test-secret" not in path.read_bytes()
    assert load_learned_state(path) == entries


def test_profile_isolation_state_paths_differ(tmp_path):
    home_a = tmp_path / "profile-a"
    home_b = tmp_path / "profile-b"
    path_a = learned_state_path(home_a)
    path_b = learned_state_path(home_b)
    assert path_a != path_b
    assert path_a == home_a / "cache" / "model_limit_buckets.json"

    key = _key()
    entry = _learned(key)
    save_learned_state({learned_entry_id(key, entry.bench_scope): entry}, path_a)
    assert learned_entry_id(key, entry.bench_scope) in load_learned_state(path_a)
    assert load_learned_state(path_b) == {}


def test_infer_window_expiry_hint_branches():
    # Stated reset wins uncapped, even beyond the seven-day guess cap.
    assert infer_window_expiry(NOW, reset_at=NOW + 30 * 86400) == NOW + 30 * 86400
    # Weekly guess is exactly the cap; daily guess is the next UTC midnight.
    assert infer_window_expiry(NOW, hint="weekly") == NOW + WEEK
    daily = infer_window_expiry(NOW, hint="daily")
    assert NOW < daily <= NOW + 86400
    assert daily % 86400 == 0
    # No hint defaults to one day, within the cap.
    assert infer_window_expiry(NOW) == NOW + 86400
