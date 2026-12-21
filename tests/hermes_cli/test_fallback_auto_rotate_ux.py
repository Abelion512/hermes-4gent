"""UX surfaces for model-limit auto-rotate (Task 6): bucket copy, fallback
list/check lines, ``model.options`` limit buckets, dashboard toggle, and the
``hermes fallback auto-rotate on|off`` beginner toggle.
"""
from __future__ import annotations

import argparse
import time
import types
from datetime import UTC, datetime

import pytest
import hermes_yaml as yaml

from agent.model_limit_buckets import (
    LearnedEntry,
    learned_entry_id,
    make_bucket_key,
    parse_auto_rotate_config,
    save_learned_state,
)
from agent.models_dev import ModelCapabilities
from hermes_cli import fallback_check as fc
from hermes_cli.fallback_cmd import BUCKET_LABEL_COPY, cmd_fallback_list, describe_bucket_label

_KEY = "sk-fbcheck" + "K" * 30


def _home():
    from hermes_constants import get_hermes_home

    return get_hermes_home()


def _write_config(data: dict) -> None:
    (_home() / "config.yaml").write_text(yaml.safe_dump(data), encoding="utf-8")


def _read_raw_config() -> dict:
    return yaml.safe_load((_home() / "config.yaml").read_text(encoding="utf-8")) or {}


def test_describe_bucket_label_copy():
    assert BUCKET_LABEL_COPY == {
        "unlimited": "no detected limit",
        "limited": "limited quota",
        "unknown": "not yet known",
        "paid_metered": "paid — not used automatically",
    }
    assert describe_bucket_label("unlimited") == "no detected limit"
    assert describe_bucket_label("limited") == "limited quota"
    assert describe_bucket_label("unknown") == "not yet known"
    assert describe_bucket_label("paid_metered") == "paid — not used automatically"


def test_list_shows_bucket_reset_and_capability_for_top_candidates(monkeypatch, capsys):
    now = time.time()
    reset_at = now + 3600
    key = make_bucket_key("p", "limited-m")
    save_learned_state({
        learned_entry_id(key, "per-model"): LearnedEntry(
            key=key, label="limited", bench_scope="per-model", learned_at=now,
            reset_at=reset_at, benched_until=None, window_expires_at=now + 604800,
        ),
    })
    _write_config({
        "model": {"provider": "primary", "default": "main-m"},
        "fallback_providers": [
            {"provider": "p", "model": "limited-m"},
            {"provider": "p", "model": "degraded-m"},
        ],
    })
    monkeypatch.setattr(
        "hermes_cli.fallback_config.discover_credentialed_candidates", lambda config: [])
    monkeypatch.setattr(
        "agent.models_dev.get_model_capabilities",
        lambda provider, model, config=None: ModelCapabilities(supports_tools=False)
        if model == "degraded-m" else ModelCapabilities(supports_tools=True),
    )

    cmd_fallback_list(types.SimpleNamespace())

    out = capsys.readouterr().out
    assert "limited quota" in out
    assert f"resets {datetime.fromtimestamp(reset_at, UTC).isoformat()}" in out
    assert "reduced capability" in out


def test_check_reports_invalid_keys_plainly(capsys):
    _write_config({
        "custom_providers": [{"name": "local-oai", "base_url": "http://127.0.0.1:9/v1", "api_key": _KEY}],
        "fallback_providers": [{"provider": "local-oai", "model": "good"}],
        "fallback": {"allow_paid_metered": "yes"},
    })
    warning = parse_auto_rotate_config({"allow_paid_metered": "yes"}).warnings[0]

    fc.cmd_fallback_check(types.SimpleNamespace(live=False, json=False))

    out = capsys.readouterr().out
    assert warning in out
    assert "fallback.allow_paid_metered" in out
    assert "keeping paid metered models out" in out


def test_check_reports_invalid_limit_bucket_pin(capsys):
    _write_config({
        "custom_providers": [{"name": "local-oai", "base_url": "http://127.0.0.1:9/v1", "api_key": _KEY}],
        "fallback_providers": [{"provider": "local-oai", "model": "good"}],
        "model_overrides": {"local-oai": {"good": {"limit_bucket": "bogus-bucket"}}},
    })

    fc.cmd_fallback_check(types.SimpleNamespace(live=False, json=False))

    out = capsys.readouterr().out
    assert "model_overrides.local-oai.good.limit_bucket" in out
    assert "ignoring" in out.lower()


def test_check_live_probes_unknown_once(monkeypatch, capsys):
    _write_config({
        "custom_providers": [{"name": "local-oai", "base_url": "http://127.0.0.1:9/v1", "api_key": _KEY}],
        "fallback_providers": [],
        "fallback": {"allow_paid_metered": "yes"},
    })
    unknown_entry = {"provider": "local-oai", "model": "unknown-m",
                     "base_url": "https://example.invalid/v1"}
    monkeypatch.setattr(
        "hermes_cli.fallback_config.discover_credentialed_candidates",
        lambda config: [dict(unknown_entry)],
    )
    calls: list[str] = []

    def fake_live(entry, result):
        calls.append(entry["model"])
        result.inference_ready = True
        return result

    monkeypatch.setattr(fc, "check_entry_live", fake_live)
    warning = parse_auto_rotate_config({"allow_paid_metered": "yes"}).warnings[0]

    fc.cmd_fallback_check(types.SimpleNamespace(live=True, json=False))

    out = capsys.readouterr().out
    assert calls == ["unknown-m"]
    assert warning in out
    assert "unknown-m" in out


def test_model_options_payload_gains_limit_buckets(monkeypatch):
    from hermes_cli import inventory

    now = time.time()
    key = make_bucket_key("p1", "m1")
    save_learned_state({
        learned_entry_id(key, "per-model"): LearnedEntry(
            key=key, label="limited", bench_scope="per-model", learned_at=now,
            reset_at=None, benched_until=None, window_expires_at=now + 604800,
        ),
    })
    monkeypatch.setattr(
        inventory, "build_models_payload",
        lambda ctx, **kw: {
            "providers": [{"slug": "p1", "name": "P1", "models": ["m1", "m2"]}],
            "model": "", "provider": "",
        },
    )
    monkeypatch.setattr(inventory, "_apply_limits", lambda rows: None)
    monkeypatch.setattr(inventory, "_apply_usage", lambda rows, **_: None)  # the picker passes context=
    monkeypatch.setattr(inventory, "_prewarm_pricing_async", lambda *a, **k: None)
    ctx = inventory.ConfigContext(
        current_provider="", current_model="", current_base_url="",
        user_providers={}, custom_providers=[])

    payload = inventory.build_model_options_payload(ctx)

    assert payload["providers"][0]["limit_buckets"]["m1"] == "limited"
    assert payload["providers"][0]["limit_buckets"]["m2"] == "unknown"

    def boom(*_a, **_k):
        raise RuntimeError("boom")

    monkeypatch.setattr("hermes_cli.fallback_config.bucket_view_for_entry", boom)
    rows = [{"slug": "p1", "models": ["m1"]}]
    inventory._apply_limit_buckets(rows, config={}, learned={})
    assert rows[0]["limit_buckets"] == {"m1": "unknown"}


def test_limit_buckets_malformed_models_row_does_not_fail_payload():
    from hermes_cli import inventory

    class ExplodingModels:
        def __iter__(self):
            raise RuntimeError("models exploded")

    rows = [
        {"slug": "bad", "models": ExplodingModels()},
        {"slug": "p1", "models": ["m1"]},
    ]
    inventory._apply_limit_buckets(rows, config={}, learned={})
    assert rows[0]["limit_buckets"] == {}
    assert rows[1]["limit_buckets"] == {"m1": "unknown"}


def test_dashboard_schema_exposes_auto_rotate_toggle_only():
    from hermes_cli.web_server_config import _SCHEMA_OVERRIDES, CONFIG_SCHEMA

    assert CONFIG_SCHEMA["fallback.auto_rotate"]["type"] == "boolean"
    assert CONFIG_SCHEMA["fallback.auto_rotate"]["description"] == (
        "Automatically switch model when a limit is hit")
    assert "fallback.auto_rotate" in _SCHEMA_OVERRIDES
    # ``allow_paid_metered`` stays reachable only through the auto-built
    # defaults schema — this task adds no override for it.
    assert "fallback.allow_paid_metered" in CONFIG_SCHEMA
    assert "fallback.allow_paid_metered" not in _SCHEMA_OVERRIDES


def test_fallback_toggle_writes_config(capsys):
    _write_config({})
    from hermes_cli.fallback_cmd import cmd_fallback, cmd_fallback_auto_rotate
    from hermes_cli.subcommands.fallback import build_fallback_parser

    parser = argparse.ArgumentParser()
    build_fallback_parser(parser.add_subparsers(dest="command"))

    args = parser.parse_args(["fallback", "auto-rotate", "on"])
    assert args.fallback_command == "auto-rotate"
    cmd_fallback(args)
    # Effective (loader-merged) view: ``on`` equals the shipped default, so
    # ``save_config`` may prune the raw key while the value is still True.
    from hermes_cli.config import load_config

    assert load_config()["fallback"]["auto_rotate"] is True

    args = parser.parse_args(["fallback", "auto-rotate", "off"])
    cmd_fallback(args)
    assert _read_raw_config()["fallback"]["auto_rotate"] is False
    assert load_config()["fallback"]["auto_rotate"] is False

    with pytest.raises(SystemExit) as exc:
        cmd_fallback_auto_rotate(types.SimpleNamespace(state="maybe"))
    assert exc.value.code == 2
    assert "usage" in capsys.readouterr().out.lower()
