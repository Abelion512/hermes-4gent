"""Behaviour contracts for fallback auto-rotate config parsing (Task 1).

Zero-config defaults must reproduce the shipped defaults exactly;
invalid values fail closed (paid stays off, caps clamp to 0, bad
pins/excludes ignored) with warnings naming the offending key.
"""

from __future__ import annotations

from agent.model_limit_buckets import (
    AutoRotateConfig,
    manual_pin_for,
    parse_auto_rotate_config,
)
from hermes_cli.config_defaults import DEFAULT_CONFIG


def test_zero_config_defaults():
    expected = AutoRotateConfig(
        auto_rotate=True, allow_paid_metered=False, max_rotations_per_turn=0, auto_exclude=(),
    )
    assert parse_auto_rotate_config({"min_switch_reset_seconds": 0}) == expected
    assert parse_auto_rotate_config(DEFAULT_CONFIG["fallback"]) == expected
    assert parse_auto_rotate_config(None) == expected


def test_invalid_allow_paid_metered_fails_closed():
    cfg = parse_auto_rotate_config({"allow_paid_metered": "yes-please"})
    assert cfg.allow_paid_metered is False
    assert any("fallback.allow_paid_metered" in w for w in cfg.warnings)


def test_invalid_pin_and_exclude_entries_ignored():
    overrides = {"prov": {"mod": {"limit_bucket": "free-ish"}}}
    assert manual_pin_for(overrides, "prov", "mod") is None

    valid = {"prov": {"mod": {"limit_bucket": "limited"}}}
    assert manual_pin_for(valid, "prov", "mod") == "limited"

    cfg = parse_auto_rotate_config({"auto_exclude": ["ok/mod", 42, ""]})
    assert cfg.auto_exclude == ("ok/mod",)
    assert len(cfg.warnings) == 2


def test_negative_max_rotations_clamped_to_zero():
    cfg = parse_auto_rotate_config({"max_rotations_per_turn": -3})
    assert cfg.max_rotations_per_turn == 0
    assert any("fallback.max_rotations_per_turn" in w for w in cfg.warnings)


def test_invalid_limit_bucket_pin_warns_and_is_ignored():
    overrides = {"prov": {"mod": {"limit_bucket": "free-ish"}}}
    cfg = parse_auto_rotate_config({}, overrides)
    assert manual_pin_for(overrides, "prov", "mod") is None
    assert any(
        "model_overrides.prov.mod.limit_bucket" in w and "ignoring" in w.lower()
        for w in cfg.warnings
    ), cfg.warnings


def test_valid_limit_bucket_pin_no_warning():
    overrides = {"prov": {"mod": {"limit_bucket": "limited"}}}
    cfg = parse_auto_rotate_config({}, overrides)
    assert manual_pin_for(overrides, "prov", "mod") == "limited"
    assert not any("model_overrides" in w for w in cfg.warnings)


def test_unset_limit_bucket_pin_no_warning():
    overrides = {"prov": {"mod": {"context_window": 64000}}, "other": {"x": {}}}
    for candidate in (overrides, {}, None):
        cfg = parse_auto_rotate_config({}, candidate)
        assert not any("model_overrides" in w for w in cfg.warnings), cfg.warnings
