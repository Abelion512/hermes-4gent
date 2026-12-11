"""Model-limit bucket registry: classification, learned state, auto-rotate config.

A bucket is one credentialed route (provider + normalized base_url +
credential fingerprint); models on the same route may share a bucket or
carry per-model learned entries. Classification precedence is manual pin >
fresh learned entry > catalog label > seed label > ``unknown``. Learned
state is a disposable, profile-scoped JSON cache keyed by hashed
credential fingerprints only — raw secrets are never persisted.
"""

from __future__ import annotations

import hashlib
import json
import math
import time
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Literal, Mapping

from hermes_constants import get_hermes_home
from utils import atomic_write_text

from agent.models_dev import ModelCapabilities

BucketLabel = Literal["unlimited", "limited", "unknown", "paid_metered"]
BenchScope = Literal["per-model", "per-account", "per-provider"]
LimitSource = Literal["pin", "learned", "catalog", "seed", "unknown"]
LearningKind = Literal[
    "model_limit", "account_limit", "credit_billing_unknown",
    "model_not_found", "headers_exhausted", "success_headers",
    "success_no_headers", "probe_success", "probe_limit",
]

MAX_WINDOW_SECONDS = 604800
DEFAULT_INFERRED_WINDOW_SECONDS = 86400
IDENTIFIER_MAX_LEN = 256
TIER_ORDER: tuple[BucketLabel, ...] = ("unlimited", "limited", "unknown", "paid_metered")
PROBE_MAX_OUTPUT_TOKENS = 1

_BUCKET_LABELS: frozenset[str] = frozenset(TIER_ORDER)
_BENCH_SCOPES: frozenset[str] = frozenset({"per-model", "per-account", "per-provider"})
_STATE_FILENAME = "model_limit_buckets.json"

__all__ = [
    "DEFAULT_INFERRED_WINDOW_SECONDS",
    "IDENTIFIER_MAX_LEN",
    "MAX_WINDOW_SECONDS",
    "PROBE_MAX_OUTPUT_TOKENS",
    "TIER_ORDER",
    "AutoRotateConfig",
    "BenchScope",
    "BucketKey",
    "BucketLabel",
    "BucketView",
    "LearnedEntry",
    "LearningKind",
    "LimitSource",
    "classify_candidate",
    "fingerprint_credential",
    "infer_window_expiry",
    "is_benched",
    "learned_entry_id",
    "learned_state_path",
    "load_learned_state",
    "make_bucket_id",
    "make_bucket_key",
    "manual_pin_for",
    "parse_auto_rotate_config",
    "save_learned_state",
]


@dataclass(frozen=True)
class BucketKey:
    provider: str
    model: str
    base_url: str = ""
    credential_fingerprint: str = ""


@dataclass(frozen=True)
class BucketView:
    key: BucketKey
    bucket_id: str
    label: BucketLabel
    source: LimitSource
    reset_at: float | None = None
    bench_scope: BenchScope | None = None
    benched_until: float | None = None
    capabilities: ModelCapabilities | None = None
    curated: bool = False


@dataclass(frozen=True)
class LearnedEntry:
    key: BucketKey
    label: BucketLabel
    bench_scope: BenchScope | None
    learned_at: float
    reset_at: float | None
    benched_until: float | None
    window_expires_at: float | None
    last_probed_at: float | None = None
    removed_from_discovery: bool = False


@dataclass(frozen=True)
class AutoRotateConfig:
    auto_rotate: bool = True
    allow_paid_metered: bool = False
    max_rotations_per_turn: int = 0
    auto_exclude: tuple[str, ...] = ()
    warnings: tuple[str, ...] = ()


def learned_state_path(home: Path | None = None) -> Path:
    """Profile-scoped learned-state file, resolved at call time (never import)."""
    root = Path(home) if home is not None else get_hermes_home()
    return root / "cache" / _STATE_FILENAME


def fingerprint_credential(secret: str | None) -> str:
    if not secret:
        return ""
    return hashlib.sha256(secret.encode("utf-8")).hexdigest()[:32]


def _normalized_base_url(base_url: str) -> str:
    return (base_url or "").strip().rstrip("/").lower()


def make_bucket_id(provider: str, base_url: str, credential_fingerprint: str) -> str:
    parts = [
        (provider or "").strip().lower(),
        _normalized_base_url(base_url),
        credential_fingerprint or "",
    ]
    return hashlib.sha256("\x1f".join(parts).encode("utf-8")).hexdigest()[:32]


def make_bucket_key(
    provider: str, model: str, base_url: str = "", credential_fingerprint: str = "",
) -> BucketKey:
    return BucketKey(
        provider=(provider or "").strip().lower(),
        model=(model or "").strip(),
        base_url=_normalized_base_url(base_url),
        credential_fingerprint=credential_fingerprint or "",
    )


def learned_entry_id(key: BucketKey, bench_scope: BenchScope | None) -> str:
    bucket_id = make_bucket_id(key.provider, key.base_url, key.credential_fingerprint)
    if bench_scope == "per-model":
        return f"{bucket_id}:{key.model.lower()}"
    return f"{bucket_id}:"


def _has_control_chars(text: str) -> bool:
    return any(ord(ch) < 32 or ord(ch) == 127 for ch in text)


def _valid_identifier(value: Any, *, allow_empty: bool = False) -> str | None:
    if not isinstance(value, str):
        return None
    cleaned = value.strip()
    if len(cleaned) > IDENTIFIER_MAX_LEN or _has_control_chars(cleaned):
        return None
    if not cleaned and not allow_empty:
        return None
    return cleaned


def parse_auto_rotate_config(fallback_cfg: Any, model_overrides: Any = None) -> AutoRotateConfig:
    """Parse ``fallback:`` auto-rotate keys, failing closed with warnings.

    ``model_overrides`` pins are validated lazily via :func:`manual_pin_for`
    at classification time, so this parser only clamps the fallback keys.
    """
    warnings: list[str] = []
    cfg: dict[str, Any] = {}
    if isinstance(fallback_cfg, dict):
        cfg = fallback_cfg
    elif fallback_cfg is not None:
        warnings.append("fallback: expected a mapping of auto-rotate settings; ignoring it")

    auto_rotate = True
    if "auto_rotate" in cfg:
        if isinstance(cfg["auto_rotate"], bool):
            auto_rotate = cfg["auto_rotate"]
        else:
            warnings.append("fallback.auto_rotate: expected a boolean; using true")

    allow_paid_metered = False
    if "allow_paid_metered" in cfg:
        if cfg["allow_paid_metered"] is True:
            allow_paid_metered = True
        elif cfg["allow_paid_metered"] is not False:
            warnings.append(
                "fallback.allow_paid_metered: expected a boolean; keeping paid metered models out"
            )

    max_rotations = 0
    if "max_rotations_per_turn" in cfg:
        raw_max = cfg["max_rotations_per_turn"]
        if isinstance(raw_max, bool) or not isinstance(raw_max, int) or raw_max < 0:
            warnings.append(
                "fallback.max_rotations_per_turn: expected a non-negative integer; using 0 (unlimited)"
            )
        else:
            max_rotations = raw_max

    auto_exclude: list[str] = []
    if "auto_exclude" in cfg:
        raw_exclude = cfg["auto_exclude"]
        if not isinstance(raw_exclude, list):
            warnings.append("fallback.auto_exclude: expected a list of provider/model strings; ignoring it")
        else:
            for entry in raw_exclude:
                cleaned = _valid_identifier(entry)
                if cleaned is None:
                    warnings.append(
                        f"fallback.auto_exclude: dropping invalid entry {entry!r} "
                        "(expected a provider/model string)"
                    )
                else:
                    auto_exclude.append(cleaned)

    return AutoRotateConfig(
        auto_rotate=auto_rotate,
        allow_paid_metered=allow_paid_metered,
        max_rotations_per_turn=max_rotations,
        auto_exclude=tuple(auto_exclude),
        warnings=tuple(warnings),
    )


def manual_pin_for(model_overrides: Any, provider: str, model: str) -> BucketLabel | None:
    """Manual ``limit_bucket`` pin for provider/model, or None when unset/invalid."""
    if not isinstance(model_overrides, dict):
        return None
    provider_key = (provider or "").strip()
    model_key = (model or "").strip()
    if not provider_key or not model_key:
        return None
    section = model_overrides.get(provider_key)
    if not isinstance(section, dict):
        section = next(
            (value for key, value in model_overrides.items()
             if isinstance(key, str) and key.lower() == provider_key.lower() and isinstance(value, dict)),
            None,
        )
    if section is None:
        return None
    entry = section.get(model_key)
    if not isinstance(entry, dict):
        model_lower = model_key.lower()
        entry = next(
            (value for mid, value in section.items()
             if isinstance(mid, str) and mid != "_default" and mid.lower() == model_lower
             and isinstance(value, dict)),
            None,
        )
    if entry is None:
        return None
    raw = entry.get("limit_bucket")
    if isinstance(raw, str) and raw.strip() in _BUCKET_LABELS:
        return raw.strip()  # type: ignore[return-value]
    return None


def _valid_label(value: Any) -> BucketLabel | None:
    if isinstance(value, str) and value in _BUCKET_LABELS:
        return value  # type: ignore[return-value]
    return None


def _valid_bench_scope(value: Any) -> BenchScope | None:
    if isinstance(value, str) and value in _BENCH_SCOPES:
        return value  # type: ignore[return-value]
    return None


def _finite_number(value: Any) -> float | None:
    if isinstance(value, bool) or not isinstance(value, (int, float)):
        return None
    number = float(value)
    return number if math.isfinite(number) else None


def _optional_number(raw: dict[str, Any], field: str) -> tuple[bool, float | None]:
    value = raw.get(field)
    if value is None:
        return True, None
    number = _finite_number(value)
    return number is not None, number


def _entry_from_payload(raw: Any) -> LearnedEntry | None:
    if not isinstance(raw, dict):
        return None
    provider = _valid_identifier(raw.get("provider"))
    model = _valid_identifier(raw.get("model"))
    base_url = _valid_identifier(raw.get("base_url", ""), allow_empty=True)
    fingerprint = _valid_identifier(raw.get("credential_fingerprint", ""), allow_empty=True)
    if provider is None or model is None or base_url is None or fingerprint is None:
        return None
    label = _valid_label(raw.get("label"))
    if label is None:
        return None
    raw_scope = raw.get("bench_scope")
    bench_scope = _valid_bench_scope(raw_scope)
    if raw_scope is not None and bench_scope is None:
        return None
    learned_at = _finite_number(raw.get("learned_at"))
    if learned_at is None:
        return None
    numbers: dict[str, float | None] = {}
    for field in ("reset_at", "benched_until", "window_expires_at", "last_probed_at"):
        ok, number = _optional_number(raw, field)
        if not ok:
            return None
        numbers[field] = number
    removed = raw.get("removed_from_discovery", False)
    if not isinstance(removed, bool):
        return None
    return LearnedEntry(
        key=make_bucket_key(provider, model, base_url, fingerprint),
        label=label,
        bench_scope=bench_scope,
        learned_at=learned_at,
        reset_at=numbers["reset_at"],
        benched_until=numbers["benched_until"],
        window_expires_at=numbers["window_expires_at"],
        last_probed_at=numbers["last_probed_at"],
        removed_from_discovery=removed,
    )


def _entry_to_payload(entry: LearnedEntry) -> dict[str, Any]:
    return {
        "provider": entry.key.provider,
        "model": entry.key.model,
        "base_url": entry.key.base_url,
        "credential_fingerprint": entry.key.credential_fingerprint,
        "label": entry.label,
        "bench_scope": entry.bench_scope,
        "learned_at": entry.learned_at,
        "reset_at": entry.reset_at,
        "benched_until": entry.benched_until,
        "window_expires_at": entry.window_expires_at,
        "last_probed_at": entry.last_probed_at,
        "removed_from_discovery": entry.removed_from_discovery,
    }


def load_learned_state(path: Path | None = None) -> dict[str, LearnedEntry]:
    """Load learned entries; missing/corrupt file ⇒ {}, malformed entries skipped."""
    target = Path(path) if path is not None else learned_state_path()
    try:
        text = target.read_text(encoding="utf-8")
    except (OSError, UnicodeDecodeError):
        return {}
    try:
        data = json.loads(text)
    except ValueError:
        return {}
    if not isinstance(data, dict):
        return {}
    raw_entries = data.get("entries", data)
    if not isinstance(raw_entries, dict):
        return {}
    entries: dict[str, LearnedEntry] = {}
    for entry_id, raw in raw_entries.items():
        if not isinstance(entry_id, str) or not entry_id:
            continue
        entry = _entry_from_payload(raw)
        if entry is not None:
            entries[entry_id] = entry
    return entries


def save_learned_state(entries: Mapping[str, LearnedEntry], path: Path | None = None) -> None:
    target = Path(path) if path is not None else learned_state_path()
    payload_entries: dict[str, dict[str, Any]] = {}
    for entry_id, entry in entries.items():
        if not isinstance(entry_id, str) or not entry_id:
            continue
        payload = _entry_to_payload(entry)
        if _entry_from_payload(payload) is not None:
            payload_entries[entry_id] = payload
    text = json.dumps({"entries": payload_entries}, indent=2, sort_keys=True) + "\n"
    atomic_write_text(target, text)


def classify_candidate(
    key: BucketKey, *, pin: BucketLabel | None = None, learned: LearnedEntry | None = None,
    catalog_label: BucketLabel | None = None, seed_label: BucketLabel | None = None,
    capabilities: ModelCapabilities | None = None, now: float | None = None,
) -> BucketView:
    now_value = time.time() if now is None else float(now)
    bucket_id = make_bucket_id(key.provider, key.base_url, key.credential_fingerprint)

    bench_active = (
        learned is not None
        and learned.benched_until is not None
        and learned.benched_until > now_value
    )
    learned_applies = learned is not None and (
        (learned.window_expires_at is not None and now_value < learned.window_expires_at)
        or (learned.window_expires_at is None and bench_active)
    )

    label: BucketLabel = "unknown"
    source: LimitSource = "unknown"
    pin_label = _valid_label(pin)
    catalog = _valid_label(catalog_label)
    seed = _valid_label(seed_label)
    if pin_label is not None:
        label, source = pin_label, "pin"
    elif learned_applies and _valid_label(learned.label) is not None:  # type: ignore[union-attr]
        label, source = learned.label, "learned"  # type: ignore[union-attr]
    elif catalog is not None:
        label, source = catalog, "catalog"
    elif seed is not None:
        label, source = seed, "seed"

    reset_at: float | None = None
    bench_scope: BenchScope | None = None
    benched_until: float | None = None
    if learned is not None and (source == "learned" or bench_active):
        reset_at = learned.reset_at
        bench_scope = learned.bench_scope
        benched_until = learned.benched_until

    return BucketView(
        key=key,
        bucket_id=bucket_id,
        label=label,
        source=source,
        reset_at=reset_at,
        bench_scope=bench_scope,
        benched_until=benched_until,
        capabilities=capabilities,
    )


def is_benched(view: BucketView, now: float) -> bool:
    return view.benched_until is not None and view.benched_until > now


def infer_window_expiry(
    now: float, *, reset_at: float | None = None, hint: Literal["daily", "weekly"] | None = None,
) -> float:
    if reset_at is not None:
        return float(reset_at)
    if hint == "daily":
        moment = datetime.fromtimestamp(now, tz=UTC)
        next_midnight = moment.replace(hour=0, minute=0, second=0, microsecond=0) + timedelta(days=1)
        return min(next_midnight.timestamp(), now + MAX_WINDOW_SECONDS)
    if hint == "weekly":
        return now + MAX_WINDOW_SECONDS
    return min(now + DEFAULT_INFERRED_WINDOW_SECONDS, now + MAX_WINDOW_SECONDS)
