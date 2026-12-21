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
import logging
import math
import os
import time
from collections.abc import Set as AbstractSet
from dataclasses import dataclass, replace
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any, Literal, Mapping

from hermes_constants import get_hermes_home
from utils import atomic_write_text

from agent.models_dev import ModelCapabilities

logger = logging.getLogger(__name__)

_setup_failure_logged: set[str] = set()


def _log_setup_failure_once(site: str, exc: BaseException) -> None:
    """Loud once-per-site degradation for best-effort setup resolution."""
    if site in _setup_failure_logged:
        return
    _setup_failure_logged.add(site)
    logger.error(
        "model-limit %s failed (%s: %s); degrading to legacy routing",
        site, type(exc).__name__, exc,
    )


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
    "LearningEvent",
    "LearningKind",
    "LimitSource",
    "apply_learning_transition",
    "auto_rotate_bucket_lines",
    "capability_tier",
    "classify_candidate",
    "filter_rotation_views",
    "fingerprint_credential",
    "infer_bench_scope",
    "infer_window_expiry",
    "is_benched",
    "is_same_bucket_as_failed",
    "learned_entry_id",
    "learned_state_path",
    "learning_event_from_error",
    "load_learned_state",
    "make_bucket_id",
    "make_bucket_key",
    "manual_pin_for",
    "parse_auto_rotate_config",
    "probe_due",
    "record_learning_from_error",
    "record_learning_from_headers",
    "record_probe_outcome",
    "resolve_candidate_bucket_key",
    "save_learned_state",
    "tried_candidate_key",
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
    removed_from_discovery: bool = False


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
class LearningEvent:
    kind: LearningKind
    key: BucketKey
    now: float
    reset_at: float | None = None
    headers_remaining: int | None = None
    window_hint: Literal["daily", "weekly"] | None = None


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


_candidate_runtime_cache: dict[str, dict[str, Any] | None] = {}


def _candidate_config_identity() -> str:
    """Config dimension of the runtime identity, reusing load_config's own
    invalidation machinery. Live config: the file-signature tuple from
    ``_load_config_cache_sig`` (config + managed-file stats) — the same
    signature whose mismatch makes `load_config` reload, so a cache hit here
    can never outlive a config edit the loader would have honored. Worker
    config snapshots (embedding hosts) digest by sorted-JSON hash. Frozen
    runtime config (the contextvar every rung reads through the frozen-aware
    delegate) digests by sorted-JSON sha256 — hash only, never logged or
    stored raw, consistent with the no-secrets rule for persisted state."""
    frozen_fp = ""
    try:
        from hermes_cli.runtime_provider import _FROZEN_RUNTIME_CONFIG

        frozen = _FROZEN_RUNTIME_CONFIG.get()
        if frozen is not None:
            frozen_fp = hashlib.sha256(
                json.dumps(frozen, sort_keys=True, default=str).encode("utf-8")
            ).hexdigest()
    except Exception as exc:  # health: allow BLE001 -- frozen digest best-effort; empty segment only changes the cache key
        _log_setup_failure_once("frozen config identity", exc)
        frozen_fp = ""
    try:
        from hermes_cli.config import _load_config_cache_sig, _worker_config_snapshot, get_config_path

        snapshot = _worker_config_snapshot()
        if snapshot is not None:
            live_fp = "worker:" + hashlib.sha256(
                json.dumps(snapshot, sort_keys=True, default=str).encode("utf-8")
            ).hexdigest()
        else:
            live_fp = repr(_load_config_cache_sig(get_config_path()))
    except Exception as exc:  # health: allow BLE001 -- live config identity best-effort; effective-config digest tried below
        _log_setup_failure_once("live config identity", exc)
        try:
            from hermes_cli.runtime_provider import load_config as _effective_load_config

            live_fp = "cfg:" + hashlib.sha256(
                json.dumps(_effective_load_config(), sort_keys=True, default=str).encode("utf-8")
            ).hexdigest()
        except Exception as exc2:  # health: allow BLE001 -- config identity unavailable; opaque cache segment only
            _log_setup_failure_once("effective config identity", exc2)
            live_fp = "cfg:unavailable"
    return f"{live_fp}\x1ffrozen:{frozen_fp}"


def _candidate_runtime_identity(kwargs: Mapping[str, Any]) -> str:
    """Digest of every dimension runtime resolution depends on: requested
    provider, target model, explicit base/key, active Hermes home, profile
    secret scope, process environment, the credential files under home
    (``auth.json`` pool/oauth state, ``.env``), and the effective config
    (live file signature / worker snapshot + frozen runtime config — see
    `_candidate_config_identity`). Any in-process change to one of them
    changes the digest, so a cached resolution can never diverge from a
    later live-agent write key for the same logical route. Secrets enter
    only as sha256 digests; raw values are never stored."""
    home = ""
    file_state = ""
    try:
        home = str(get_hermes_home())
    except Exception as exc:  # health: allow BLE001 -- home lookup best-effort; empty segment only changes the cache key
        _log_setup_failure_once("hermes home identity", exc)
        home = ""
    if home:
        stats = []
        for name in ("auth.json", ".env"):
            try:
                stat = (Path(home) / name).stat()
                stats.append(f"{name}:{stat.st_mtime_ns}:{stat.st_size}")
            except OSError:
                stats.append(f"{name}:absent")
        file_state = "\x1f".join(stats)
    scope_fp = ""
    try:
        from agent.secret_scope import current_secret_scope

        scope = current_secret_scope()
        if scope:
            joined = "\x1f".join(f"{key}={scope[key]}" for key in sorted(scope))
            scope_fp = hashlib.sha256(joined.encode("utf-8")).hexdigest()
    except Exception as exc:  # health: allow BLE001 -- secret scope best-effort; empty segment only changes the cache key
        _log_setup_failure_once("secret scope identity", exc)
        scope_fp = ""
    env_fp = hashlib.sha256(
        "\x1f".join(f"{key}={os.environ[key]}" for key in sorted(os.environ)).encode("utf-8")
    ).hexdigest()
    parts = (
        str(kwargs.get("requested") or "").strip().lower(),
        str(kwargs.get("target_model") or ""),
        str(kwargs.get("explicit_base_url") or ""),
        fingerprint_credential(str(kwargs.get("explicit_api_key") or "") or None),
        home,
        scope_fp,
        env_fp,
        file_state,
        _candidate_config_identity(),
    )
    return hashlib.sha256("\x1f".join(parts).encode("utf-8")).hexdigest()


def _resolve_candidate_runtime(entry: Mapping[str, Any]) -> dict[str, Any] | None:
    """Static runtime resolution for one entry (base_url + api_key), cached by
    the full resolution identity (see `_candidate_runtime_identity`). Never
    installs left-core plugins."""
    try:
        from hermes_cli.fallback_config import fallback_entry_runtime_kwargs
        kwargs = fallback_entry_runtime_kwargs(dict(entry))
    except Exception as exc:  # health: allow BLE001 -- runtime kwargs best-effort; logged once, route degrades unresolved
        _log_setup_failure_once("candidate runtime kwargs", exc)
        return None
    cache_key = _candidate_runtime_identity(kwargs)
    if cache_key in _candidate_runtime_cache:
        return _candidate_runtime_cache[cache_key]
    runtime: dict[str, Any] | None = None
    try:
        from hermes_cli.left_core_migration import installs_held
        from hermes_cli.runtime_provider import resolve_runtime_provider

        with installs_held():
            runtime = resolve_runtime_provider(**kwargs)
    except Exception as exc:  # health: allow BLE001 -- runtime resolution best-effort; logged once, route degrades unresolved
        _log_setup_failure_once("candidate runtime resolution", exc)
        runtime = None
    _candidate_runtime_cache[cache_key] = runtime
    return runtime


def resolve_candidate_bucket_key(entry: Mapping[str, Any], *, resolve_route: bool = True) -> BucketKey:
    """THE bucket key for a chain entry — identical for learned writes and views.

    Secret: the entry's own ``api_key``/``key_env``, else the statically resolved
    runtime key. Base URL: the entry's, else the resolved runtime base. With
    ``resolve_route=False`` the route is already resolved by the caller (a live
    agent's route at failure time) and no runtime resolution runs.
    """
    safe = entry if isinstance(entry, Mapping) else {}
    provider = str(safe.get("provider") or "").strip()
    model = str(safe.get("model") or "").strip()
    base_url = str(safe.get("base_url") or "")
    secret: str | None = None
    try:
        from hermes_cli.fallback_config import resolve_entry_api_key

        secret = resolve_entry_api_key(dict(safe))
    except Exception as exc:  # health: allow BLE001 -- secret resolution best-effort; logged once, falls back to runtime key
        _log_setup_failure_once("entry secret resolution", exc)
        secret = None
    if resolve_route and provider and model and (not base_url.strip() or secret is None):
        runtime = _resolve_candidate_runtime(safe)
        if runtime:
            if not base_url.strip():
                base_url = str(runtime.get("base_url") or "")
            runtime_key = runtime.get("api_key")
            if secret is None and isinstance(runtime_key, str) and runtime_key:
                secret = runtime_key
    return make_bucket_key(provider, model, base_url, fingerprint_credential(secret))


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

    Present ``model_overrides.<provider>.<model>.limit_bucket`` pins are
    validated here: an invalid pin warns by its full key and is ignored by
    :func:`manual_pin_for` at classification time (fail-closed, unchanged);
    an unset pin stays silent.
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

    if isinstance(model_overrides, dict):
        for provider_key, section in model_overrides.items():
            if not isinstance(section, dict):
                continue
            for model_key, entry in section.items():
                if not isinstance(entry, dict) or "limit_bucket" not in entry:
                    continue
                raw_pin = entry["limit_bucket"]
                if not (isinstance(raw_pin, str) and raw_pin.strip() in _BUCKET_LABELS):
                    warnings.append(
                        f"model_overrides.{provider_key}.{model_key}.limit_bucket: "
                        "expected one of unlimited/limited/unknown/paid_metered; ignoring pin"
                    )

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
        text = target.read_text(encoding="utf-8-sig")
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
        removed_from_discovery=bool(
            learned_applies and learned is not None and learned.removed_from_discovery
        ),
    )


def is_benched(view: BucketView, now: float) -> bool:
    return view.benched_until is not None and view.benched_until > now


def tried_candidate_key(key: BucketKey) -> tuple[str, str, str, str]:
    """Candidate-level tried identity (provider/model/route + credential).

    Distinct models on one bucket have distinct keys, so a per-model
    failure never consumes a same-bucket sibling; identical candidates
    (same key) collide regardless of which chain index carried them.
    """
    return (
        (key.provider or "").strip().lower(),
        (key.model or "").strip().lower(),
        (key.base_url or "").strip().rstrip("/").lower(),
        key.credential_fingerprint or "",
    )


def auto_rotate_bucket_lines(agent: Any) -> list[str]:
    """One ``provider/model — resets <ISO8601|unknown>`` line per tried/benched
    bucket recorded by the auto-rotate walk; empty unless >1 bucket was walked."""
    records = getattr(agent, "_auto_rotate_bucket_records", None)
    # Fake agents (and older snapshots) hand back a callable or a bare attribute
    # here; only a real list of records can be listed.
    if not isinstance(records, (list, tuple)):
        return []
    seen: dict[str, dict[str, Any]] = {}
    for record in records:
        if isinstance(record, dict) and record.get("bucket_id"):
            seen.setdefault(str(record["bucket_id"]), record)
    if len(seen) <= 1:
        return []
    lines = []
    for record in seen.values():
        reset_at = record.get("reset_at")
        if isinstance(reset_at, (int, float)) and not isinstance(reset_at, bool):
            from datetime import UTC, datetime

            resets = datetime.fromtimestamp(float(reset_at), tz=UTC).isoformat()
        else:
            resets = "unknown"
        lines.append(f"{record.get('provider', '')}/{record.get('model', '')} — resets {resets}")
    return lines


def capability_tier(
    capabilities: ModelCapabilities | None, *, needs_tools: bool = True,
    needs_vision: bool = False, needs_reasoning: bool = False,
    context_tokens: int = 0,
) -> Literal["strict", "degraded"]:
    """``strict`` when the candidate meets every stated need, else ``degraded``.

    Unknown (``None``) capabilities degrade on any positive need beyond the
    tools default — vision, reasoning, or a context-size floor — and stay
    ``strict`` with no such need, matching the catalog's tools-by-default
    assumption for unresolvable models. An explicit ``None`` vision/reasoning
    flag on a known model never satisfies a positive need.
    """
    if capabilities is None:
        if needs_vision or needs_reasoning or context_tokens > 0:
            return "degraded"
        return "strict"
    if needs_tools and not capabilities.supports_tools:
        return "degraded"
    if needs_vision and capabilities.supports_vision is not True:
        return "degraded"
    if needs_reasoning and capabilities.supports_reasoning is not True:
        return "degraded"
    if context_tokens > 0 and (capabilities.context_window or 0) < context_tokens:
        return "degraded"
    return "strict"


def is_same_bucket_as_failed(view: BucketView, failed: BucketView, failed_scope: BenchScope) -> bool:
    """Same-bucket skip for an account/provider-scoped failure only.

    ``per-account`` compares the bucket id (provider + base_url + credential
    fingerprint); ``per-provider`` compares the provider alone (any route of
    that provider shares the failed quota). ``per-model`` never skips siblings.
    """
    if failed_scope == "per-provider":
        return (view.key.provider or "").strip().lower() == (failed.key.provider or "").strip().lower() and bool(
            (view.key.provider or "").strip()
        )
    if failed_scope != "per-account":
        return False
    return bool(view.bucket_id) and view.bucket_id == failed.bucket_id


def filter_rotation_views(
    views: list[BucketView], *, tried_bucket_ids: AbstractSet[str],
    tried_candidate_keys: AbstractSet[tuple[str, str, str, str]] | None = None,
    failed: BucketView | None, failed_scope: BenchScope | None,
    cfg: AutoRotateConfig, needs_vision: bool = False,
    needs_reasoning: bool = False, context_tokens: int = 0,
    now: float,
) -> list[BucketView]:
    """Rotation walk filters in pinned order, then strict before degraded.

    (1) same-bucket-as-failed on account/provider scope, (2) unexpired bench,
    (3) non-curated ``paid_metered`` unless opted in (curated entries are
    consent and always honoured), (5) already-tried candidate keys and
    bucket ids (bucket ids are recorded only for account/provider-scope
    failures, candidate keys always). Survivors are partitioned
    strict-capability first, stable within each pass.
    """
    candidate_keys = tried_candidate_keys or ()
    kept: list[BucketView] = []
    for view in views:
        if failed is not None and failed_scope is not None and is_same_bucket_as_failed(view, failed, failed_scope):
            continue
        if is_benched(view, now):
            continue
        if view.label == "paid_metered" and not view.curated and not cfg.allow_paid_metered:
            continue
        if tried_candidate_key(view.key) in candidate_keys:
            continue
        if view.bucket_id in tried_bucket_ids:
            continue
        kept.append(view)
    strict = [
        v for v in kept
        if capability_tier(v.capabilities, needs_vision=needs_vision,
                           needs_reasoning=needs_reasoning, context_tokens=context_tokens) == "strict"
    ]
    degraded = [
        v for v in kept
        if capability_tier(v.capabilities, needs_vision=needs_vision,
                           needs_reasoning=needs_reasoning, context_tokens=context_tokens) == "degraded"
    ]
    return strict + degraded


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


# ── Learning transitions ─────────────────────────────────────────────────
# Scope-aware runtime evidence -> learned entries. Every writer here sets
# window expiry through ``infer_window_expiry`` (guessed windows capped at
# ``MAX_WINDOW_SECONDS``; provider-stated resets honoured uncapped).

_learning_failure_logged: set[str] = set()
_HEADER_BUCKET_ATTRS = ("tokens_hour", "requests_hour", "tokens_min", "requests_min")
_LIMIT_REASONS = frozenset({"rate_limit", "upstream_rate_limit", "billing", "model_not_found"})


def _classified_reason(classified: Any) -> str:
    reason = getattr(classified, "reason", None)
    value = getattr(reason, "value", reason)
    return str(value).strip().lower() if value is not None else ""


def _classified_status(classified: Any) -> int | None:
    raw = getattr(classified, "status_code", None)
    if isinstance(raw, bool) or raw is None:
        return None
    try:
        return int(raw)
    except (TypeError, ValueError):
        return None


def _error_context(classified: Any) -> dict[str, Any]:
    ctx = getattr(classified, "error_context", None)
    return ctx if isinstance(ctx, dict) else {}


def _billing_unverified(classified: Any, ctx: Mapping[str, Any]) -> bool:
    if bool(ctx.get("billing_unverified")):
        return True
    try:
        return bool(getattr(classified, "billing_unverified", False))
    except Exception:  # health: allow BLE001 -- guarded attribute read; unreadable verdict stays unverified-safe
        return False


def infer_bench_scope(classified: Any) -> BenchScope | None:
    """Bench scope for a classified error, from classifier signals only.

    ``usage_window`` (Nous 402) and the ``quota_exhausted`` context the
    classifier stamps on account quota walls are account-scoped; an
    aggregator ``upstream_rate_limit`` and ``model_not_found`` are per-model
    (the routed key/model, never the upstream named in the body). An explicit
    valid scope in the error context wins.
    """
    if classified is None:
        return None
    reason = _classified_reason(classified)
    if reason not in _LIMIT_REASONS:
        return None
    ctx = _error_context(classified)
    explicit = _valid_bench_scope(
        ctx.get("bench_scope") or ctx.get("scope") or getattr(classified, "bench_scope", None)
    )
    if explicit is not None:
        return explicit
    if bool(ctx.get("usage_window")):
        return "per-account"
    if reason in {"model_not_found", "upstream_rate_limit"}:
        return "per-model"
    if reason == "rate_limit":
        return "per-account" if bool(ctx.get("quota_exhausted")) else "per-model"
    if bool(ctx.get("quota_exhausted")) and _classified_status(classified) != 402:
        return "per-account"
    return "per-model"


def _event_reset_at(classified: Any, ctx: Mapping[str, Any], reset_at: float | None) -> float | None:
    explicit = _finite_number(reset_at)
    if explicit is not None:
        return explicit
    if reset_at is not None:
        return None
    return _finite_number(ctx.get("reset_at"))


def _window_hint(classified: Any, ctx: Mapping[str, Any]) -> Literal["daily", "weekly"] | None:
    raw = ctx.get("window_hint")
    if isinstance(raw, str) and raw.strip() in ("daily", "weekly"):
        return raw.strip()  # type: ignore[return-value]
    message = str(getattr(classified, "message", "") or "").lower()
    if "weekly" in message:
        return "weekly"
    if "daily" in message or "per day" in message:
        return "daily"
    return None


def learning_event_from_error(
    classified: Any, key: BucketKey, *, reset_at: float | None = None,
    headers_remaining: int | None = None, now: float,
) -> LearningEvent | None:
    """Map a classified limit/availability error to a learning event (or None)."""
    if classified is None or key is None:
        return None
    # Deterministically repairable request-shape failures (output-cap clamp,
    # compression) are not quota signals: benching the route here would make
    # the pre-turn breaker refuse the very retry that applies the repair.
    if bool(getattr(classified, "should_compress", False)):
        return None
    _msg = str(getattr(classified, "message", "") or "")
    if _msg:
        from agent.model_metadata import (
            is_output_cap_error,
            parse_available_output_tokens_from_error,
        )

        if is_output_cap_error(_msg) or parse_available_output_tokens_from_error(_msg) is not None:
            return None
    ctx = _error_context(classified)
    reason = _classified_reason(classified)
    kind: LearningKind | None = None
    # Reason-specific mapping first: a captured zero remaining must never
    # override model_not_found removal, billing reclassification, or turn a
    # non-limit failure into a bench.
    if bool(ctx.get("usage_window")) and reason in {"billing", "rate_limit", "unknown", ""}:
        kind = "account_limit"
    elif reason == "model_not_found":
        kind = "model_not_found"
    elif reason == "billing":
        if _billing_unverified(classified, ctx):
            return None
        if bool(ctx.get("quota_exhausted")) and _classified_status(classified) != 402:
            kind = "account_limit"
        else:
            kind = "credit_billing_unknown"
    elif headers_remaining is not None and headers_remaining <= 0 and reason in _LIMIT_REASONS:
        kind = "headers_exhausted"
    elif reason == "upstream_rate_limit":
        kind = "model_limit"
    elif reason == "rate_limit":
        kind = "account_limit" if infer_bench_scope(classified) in {"per-account", "per-provider"} else "model_limit"
    else:
        return None
    return LearningEvent(
        kind=kind, key=key, now=float(now),
        reset_at=_event_reset_at(classified, ctx, reset_at),
        headers_remaining=headers_remaining,
        window_hint=_window_hint(classified, ctx),
    )


def _find_entry_with_id(
    entries: Mapping[str, LearnedEntry], key: BucketKey, scope: BenchScope,
) -> tuple[str | None, LearnedEntry | None]:
    entry_id = learned_entry_id(key, scope)
    if entry_id in entries:
        return entry_id, entries[entry_id]
    if scope == "per-model":
        bucket_id = learned_entry_id(key, "per-account")
        if bucket_id in entries:
            return bucket_id, entries[bucket_id]
    return None, None


def _find_entry(
    entries: Mapping[str, LearnedEntry], key: BucketKey, scope: BenchScope,
) -> LearnedEntry | None:
    return _find_entry_with_id(entries, key, scope)[1]


def _limited_transition(
    existing: LearnedEntry | None, scope: BenchScope, expiry: float, event: LearningEvent,
) -> tuple[BucketLabel, BenchScope, float | None]:
    return "limited", scope, expiry


def _probe_success_transition(
    existing: LearnedEntry | None, scope: BenchScope, expiry: float, event: LearningEvent,
) -> tuple[BucketLabel, BenchScope, float | None]:
    label = existing.label if existing is not None else "unknown"
    bench_scope = existing.bench_scope if existing is not None and existing.bench_scope else scope
    return label, bench_scope, None


def _probe_limit_transition(
    existing: LearnedEntry | None, scope: BenchScope, expiry: float, event: LearningEvent,
) -> tuple[BucketLabel, BenchScope, float | None]:
    label = "paid_metered" if existing is not None and existing.label == "paid_metered" else "limited"
    return label, scope, expiry


def _credit_billing_transition(
    existing: LearnedEntry | None, scope: BenchScope, expiry: float, event: LearningEvent,
) -> tuple[BucketLabel, BenchScope, float | None]:
    return "paid_metered", scope, event.reset_at


def _model_not_found_transition(
    existing: LearnedEntry | None, scope: BenchScope, expiry: float, event: LearningEvent,
) -> tuple[BucketLabel, BenchScope, float | None]:
    label = existing.label if existing is not None else "unknown"
    return label, scope, expiry


_TRANSITION_HANDLERS = {
    "probe_success": _probe_success_transition,
    "probe_limit": _probe_limit_transition,
    "credit_billing_unknown": _credit_billing_transition,
    "model_not_found": _model_not_found_transition,
}


def _transition_entry(event: LearningEvent, existing: LearnedEntry | None) -> LearnedEntry:
    kind = event.kind
    now = float(event.now)
    _scope_by_kind: dict[str, BenchScope] = {
        "model_limit": "per-model", "headers_exhausted": "per-model",
        "account_limit": "per-account", "credit_billing_unknown": "per-model",
        "model_not_found": "per-model", "probe_success": "per-model",
        "probe_limit": "per-model",
    }
    scope: BenchScope = _scope_by_kind.get(kind, "per-model")
    hint = event.window_hint
    if kind == "model_not_found" and hint is None:
        hint = "weekly"
    expiry = infer_window_expiry(now, reset_at=event.reset_at, hint=hint)
    label, bench_scope, benched_until = _TRANSITION_HANDLERS.get(
        kind, _limited_transition
    )(existing, scope, expiry, event)
    last_probed_at = now if kind in {"probe_success", "probe_limit"} else (
        existing.last_probed_at if existing is not None else None
    )
    removed = True if kind == "model_not_found" else (
        existing.removed_from_discovery if existing is not None else False
    )
    return LearnedEntry(
        key=event.key, label=label, bench_scope=bench_scope, learned_at=now,
        reset_at=event.reset_at, benched_until=benched_until,
        window_expires_at=expiry, last_probed_at=last_probed_at,
        removed_from_discovery=removed,
    )


def _sweep_bucket_siblings(
    updated: dict[str, LearnedEntry], event: LearningEvent, bucket_entry: LearnedEntry,
) -> None:
    """An account-scope bench covers sibling entries already learned on the route.

    Prior per-model ``paid_metered`` labels inside the bucket are demoted to
    ``limited`` for the window (never permanently paid), and every sibling
    entry is benched until the account expiry.
    """
    bucket_id = make_bucket_id(event.key.provider, event.key.base_url, event.key.credential_fingerprint)
    bucket_entry_id = f"{bucket_id}:"
    expiry = bucket_entry.window_expires_at or bucket_entry.benched_until
    for entry_id, current in list(updated.items()):
        if entry_id == bucket_entry_id or not entry_id.startswith(f"{bucket_id}:"):
            continue
        window = max(current.window_expires_at or 0.0, expiry or 0.0) or None
        updated[entry_id] = replace(
            current,
            label="limited" if current.label == "paid_metered" else current.label,
            reset_at=current.reset_at if current.reset_at is not None else event.reset_at,
            benched_until=bucket_entry.benched_until,
            window_expires_at=window,
        )


def apply_learning_transition(
    entries: Mapping[str, LearnedEntry], event: LearningEvent,
) -> dict[str, LearnedEntry]:
    """Apply one learning event, returning a new entries mapping (input untouched)."""
    updated = dict(entries)
    if event.kind == "success_no_headers":
        return updated
    now = float(event.now)
    if event.kind == "success_headers":
        entry_id, existing = _find_entry_with_id(updated, event.key, "per-model")
        if existing is None or entry_id is None:
            return updated
        if event.reset_at is not None:
            expiry = infer_window_expiry(now, reset_at=event.reset_at, hint=event.window_hint)
        elif existing.window_expires_at is not None:
            expiry = existing.window_expires_at
        else:
            expiry = infer_window_expiry(now, hint=event.window_hint)
        updated[entry_id] = replace(
            existing,
            reset_at=event.reset_at if event.reset_at is not None else existing.reset_at,
            window_expires_at=expiry,
        )
        return updated
    scope: BenchScope = "per-account" if event.kind == "account_limit" else "per-model"
    existing = _find_entry(updated, event.key, scope)
    entry = _transition_entry(event, existing)
    updated[learned_entry_id(event.key, entry.bench_scope)] = entry
    if event.kind == "account_limit":
        _sweep_bucket_siblings(updated, event, entry)
    return updated


def probe_due(key: BucketKey, entries: Mapping[str, LearnedEntry], now: float) -> bool:
    """True only for an ``unknown`` candidate not yet probed in its current window."""
    now_value = float(now)
    entry = _find_entry(entries, key, "per-model")
    if entry is None:
        return True
    if entry.label != "unknown":
        return False
    if entry.benched_until is not None and entry.benched_until > now_value:
        return False
    if entry.last_probed_at is None:
        return True
    if entry.last_probed_at > now_value:
        return False
    if entry.window_expires_at is not None and now_value >= entry.window_expires_at:
        return True
    return False


def record_probe_outcome(
    entries: Mapping[str, LearnedEntry], key: BucketKey, *, ok: bool, now: float,
) -> dict[str, LearnedEntry]:
    event = LearningEvent(kind="probe_success" if ok else "probe_limit", key=key, now=float(now))
    return apply_learning_transition(entries, event)


def _log_learning_failure(site: str, exc: BaseException) -> None:
    if site in _learning_failure_logged:
        return
    _learning_failure_logged.add(site)
    logger.error(
        "model-limit learning failed at %s (%s: %s); degrading to legacy routing",
        site, type(exc).__name__, exc,
    )


def _persist_learning_event(event: LearningEvent) -> None:
    """Best-effort load/apply/save; failures log once per site and degrade."""
    try:
        entries = load_learned_state()
    except Exception as exc:  # health: allow BLE001 -- learning persist is best-effort; logged once per site above
        _log_learning_failure("load_learned_state", exc)
        return
    try:
        updated = apply_learning_transition(entries, event)
    except Exception as exc:  # health: allow BLE001 -- learning persist is best-effort; logged once per site above
        _log_learning_failure("apply_learning_transition", exc)
        return
    if updated == entries:
        return
    try:
        save_learned_state(updated)
    except Exception as exc:  # health: allow BLE001 -- learning persist is best-effort; logged once per site above
        _log_learning_failure("save_learned_state", exc)
        return


def _agent_bucket_key(agent: Any, classified: Any = None) -> BucketKey:
    provider = str(getattr(agent, "provider", "") or getattr(classified, "provider", "") or "")
    model = str(getattr(agent, "model", "") or getattr(classified, "model", "") or "")
    base_url = str(getattr(agent, "base_url", "") or "")
    secret = getattr(agent, "api_key", None)
    return resolve_candidate_bucket_key(
        {"provider": provider, "model": model, "base_url": base_url,
         "api_key": secret if isinstance(secret, str) else None},
        resolve_route=False,
    )


def is_output_cap_rejection(classified: Any) -> bool:
    """True when a classified error is an output-cap rejection (frequently wrapped as a 429)."""
    message = str(getattr(classified, "message", "") or "")
    if not message:
        return False
    try:
        from agent.model_metadata import is_output_cap_error, parse_available_output_tokens_from_error

        return bool(is_output_cap_error(message)) or parse_available_output_tokens_from_error(message) is not None
    except Exception:  # health: allow BLE001 -- a parse failure must not change learning
        return False


def record_learning_from_error(
    agent: Any, classified: Any, *, reset_at: float | None = None,
    headers_remaining: int | None = None,
) -> None:
    """Record a classified error into learned state; never raises into a turn."""
    try:
        if is_output_cap_rejection(classified):
            # An output-cap rejection often arrives wrapped as a 429. It says nothing about the
            # bucket's quota, so it must not bench the route: the max_tokens clamp fixes the
            # request in one retry on the same route.
            return
        key = _agent_bucket_key(agent, classified)
        # Stash the classified error for the fallback walk's scope decision:
        # handle_api_error records learning before every recovery path, so this
        # one stash covers eager, auth, settle and max-retries activation sites.
        try:
            agent._auto_rotate_last_classified = classified
        except Exception:
            logger.debug("auto-rotate classified stash failed", exc_info=True)
        event = learning_event_from_error(
            classified, key, reset_at=reset_at, headers_remaining=headers_remaining,
            now=time.time(),
        )
    except Exception as exc:  # health: allow BLE001 -- learning recording must never raise into a turn; logged once per site
        _log_learning_failure("build_learning_event", exc)
        return
    if event is None:
        return
    _persist_learning_event(event)


def _header_int(value: Any) -> int | None:
    number = _finite_number(value)
    return int(number) if number is not None else None


def _present_remaining(bucket: Any) -> int | None:
    """Remaining only when a remaining header was present; absence is not zero.

    Tracker buckets carry ``remaining_present``; duck-typed buckets without
    the flag fall back to a present numeric ``remaining`` value.
    """
    present = getattr(bucket, "remaining_present", None)
    if isinstance(present, bool):
        return _header_int(getattr(bucket, "remaining", None)) if present else None
    return _header_int(getattr(bucket, "remaining", None))


def record_learning_from_headers(agent: Any, state: Any) -> None:
    """Record successful-call rate-limit headers; no headers is a no-op.

    A bucket whose present remaining hits 0 is a per-model
    ``headers_exhausted`` bench (a missing remaining header is absence, not
    zero); otherwise ``success_headers`` only refreshes reset/window expiry
    on an already-learned entry. Never learns ``unlimited``.
    """
    try:
        buckets = [
            bucket for attr in _HEADER_BUCKET_ATTRS
            if (bucket := getattr(state, attr, None)) is not None
            and (_header_int(getattr(bucket, "limit", None)) or 0) > 0
        ]
        if not buckets:
            return
        captured = _finite_number(getattr(state, "captured_at", None))
        now = captured if captured is not None and captured > 0 else time.time()

        def _reset_at(bucket: Any) -> float | None:
            seconds = _finite_number(getattr(bucket, "reset_seconds", None))
            return now + seconds if seconds is not None and seconds > 0 else None

        exhausted = next((b for b in buckets if _present_remaining(b) == 0), None)
        if exhausted is not None:
            event = LearningEvent(
                kind="headers_exhausted", key=_agent_bucket_key(agent), now=now,
                reset_at=_reset_at(exhausted), headers_remaining=0,
            )
        else:
            resets = [value for b in buckets if (value := _reset_at(b)) is not None]
            present = [value for b in buckets if (value := _present_remaining(b)) is not None]
            remaining = min(present) if present else None
            event = LearningEvent(
                kind="success_headers", key=_agent_bucket_key(agent), now=now,
                reset_at=max(resets) if resets else None, headers_remaining=remaining,
            )
    except Exception as exc:  # health: allow BLE001 -- header learning must never raise into a turn; logged once per site
        _log_learning_failure("build_headers_event", exc)
        return
    _persist_learning_event(event)
