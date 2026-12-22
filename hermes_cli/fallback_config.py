"""Helpers for reading the effective fallback provider chain from config."""

from __future__ import annotations

import hashlib
import logging
import time
from dataclasses import replace
from typing import TYPE_CHECKING, Any, Mapping

if TYPE_CHECKING:  # annotations only; runtime imports stay lazy (cycle-safe)
    from agent.model_limit_buckets import AutoRotateConfig, BucketView, LearnedEntry

import hermes_time

logger = logging.getLogger(__name__)

# Fingerprints (sha256 of the dropped-entry descriptions) of configs already warned
# about. ``get_fallback_chain`` runs on per-turn hot paths (gateway, TUI, cron, aux client),
# so warning per call would spam once per turn; warn once per distinct set of rejections,
# and again when that set changes.
_WARNED_DROPPED_FINGERPRINTS: set[str] = set()


def _normalized_base_url(value: Any) -> str:
    return value.strip().rstrip("/") if isinstance(value, str) else ""


def _normalize_provider_id(value: str) -> str:
    """Collapse provider aliases to the canonical id (lazy to avoid import cycles).

    ``opencode-zen`` is the legacy pre-rename id of ``opencode``; ``zen`` is a
    short alias. Without normalization, two fallback entries naming the same
    backend under different ids are kept as separate slots, shifting the chain
    and letting an alias slip past the same-backend skip (#85235).
    """
    try:
        from hermes_cli.providers import normalize_provider
    except Exception:  # pragma: no cover - import resilience
        # Silent degradation: alias collapse is disabled and we fall back to a
        # bare lowercase. Log so a future import cycle/refactor can't regress
        # the dedup invisibly.
        logger.warning(
            "fallback provider alias collapse degraded to lowercase: "
            "could not import hermes_cli.providers.normalize_provider",
            exc_info=True,
        )
        return value.lower()
    return normalize_provider(value)


def resolve_entry_api_key(entry: dict[str, Any] | None) -> str | None:
    """API key for one fallback entry: inline ``api_key``, else ``key_env``.

    Mirrors the custom-provider convention (``api_key_env`` accepted as alias); None when neither
    yields a value so ``resolve_runtime_provider`` falls through to standard credential resolution.
    ``key_env`` goes through ``agent.secret_scope.get_secret``, not raw ``os.getenv``: in a
    multiplexed gateway a bare env read ignores the active profile's scope and can return another
    profile's credential.
    """
    if not isinstance(entry, dict):
        return None
    if inline := str(entry.get("api_key") or "").strip():
        return inline
    if key_env := str(entry.get("key_env") or entry.get("api_key_env") or "").strip():
        from agent.secret_scope import get_secret
        return (get_secret(key_env) or "").strip() or None
    return None


def fallback_entry_runtime_kwargs(entry: dict[str, Any]) -> dict[str, Any]:
    """``resolve_runtime_provider`` kwargs for one fallback entry: its provider pin, model, ``base_url``
    and :func:`resolve_entry_api_key`. The one shape every resolution-time walker (CLI, gateway, TUI,
    cron) and ``hermes fallback check`` resolve an entry with, so a readiness verdict is the switch's."""
    kwargs: dict[str, Any] = {
        "requested": str(entry.get("provider") or "").strip(), "target_model": str(entry.get("model") or "").strip()}
    if entry.get("base_url"):
        kwargs["explicit_base_url"] = entry["base_url"]
    if entry_key := resolve_entry_api_key(entry):
        kwargs["explicit_api_key"] = entry_key
    return kwargs


def effective_runtime_provider(
    entry: dict[str, Any] | None, runtime: dict[str, Any] | None
) -> str:
    """Provider identity to persist/display for a resolved fallback entry.

    ``resolve_runtime_provider`` returns the bare billing class ``"custom"``
    for every named ``providers:`` / ``custom_providers:`` entry; the entry's
    configured id only survives in ``requested_provider``. Fallback resolvers
    that persist ``runtime["provider"]`` as the agent identity therefore label
    sessions/billing rows ``custom`` instead of the configured provider name —
    while the manual ``/model`` switch path correctly persists the named id
    (#98739). Same class as the delegation fix in ``agent/subagents/spawn.py``.

    Returns the entry's requested identity when the resolved provider is the
    bare ``custom`` class; a genuinely ad-hoc endpoint (requested provider IS
    ``custom``) keeps the bare class unchanged.
    """
    runtime = runtime or {}
    resolved = str(runtime.get("provider") or "").strip()
    if resolved.lower() != "custom":
        return resolved
    requested = str(
        runtime.get("requested_provider")
        or (entry or {}).get("provider")
        or ""
    ).strip()
    if requested and requested.lower() != "custom":
        return requested
    return resolved


def pre_agent_fallback_notice(
    primary_provider: Any, primary_model: Any, fallback_provider: Any, fallback_model: Any
) -> str:
    """User-visible one-shot line for a provider switch made during credential resolution, before
    any AIAgent exists (#74349). Shared by the messaging gateway, the TUI/Desktop gateway and cron
    so the three pre-agent fallback paths cannot drift in wording."""
    primary_desc = "/".join(str(p).strip() for p in (primary_provider, primary_model) if p) or "primary"
    fallback_desc = "/".join(str(p).strip() for p in (fallback_provider, fallback_model) if p) or "fallback"
    return f"⚠️ Provider fallback: {primary_desc} unavailable; using {fallback_desc} for this response."



def _is_blank(entry: Any) -> bool:
    return entry is None or entry == {} or (isinstance(entry, str) and not entry.strip())


def _fallback_candidates(key: str, raw: Any) -> list[tuple[str, Any]]:
    """Declared entries before normalization, each with its config location (``key[i]``): a lone
    dict is one entry, a list is many, and any other scalar is one (unusable) declared entry.
    ``None``, ``{}`` and a blank string declare nothing, matching how ``hermes config`` reads an
    unconfigured fallback."""
    if not isinstance(raw, list):
        return [] if _is_blank(raw) else [(key, raw)]
    return [(f"{key}[{index}]", entry) for index, entry in enumerate(raw) if not _is_blank(entry)]


def _dropped_description(where: str, entry: Any) -> str | None:
    """Why the entry at ``where`` is dropped, or ``None`` when it is usable. Names the location,
    the rejected field and the reason, never the entry's values: a dropped entry can still carry
    an inline credential in any shape (an unquoted numeric ``api_key`` included)."""
    if not isinstance(entry, dict):
        kind = "a string" if isinstance(entry, str) else f"a {type(entry).__name__}"
        return f"{where}: {kind}, not a {{provider, model}} mapping"
    missing = [
        key for key in ("provider", "model") if not str(entry.get(key) or "").strip()
    ]
    if not missing:
        return None
    return f"{where}: missing {' and '.join(repr(key) for key in missing)}"


def describe_dropped_fallback_entries(config: dict[str, Any] | None) -> list[str]:
    """Declared fallback entries (both config keys) that normalization drops, each named by
    location and reason (no entry values). Empty when nothing is declared or everything declared
    is usable. Used by the CLI to distinguish 'nothing declared' from 'declared but 0 usable'."""
    config = config or {}
    return [
        description
        for key in ("fallback_providers", "fallback_model")
        for where, entry in _fallback_candidates(key, config.get(key))
        if (description := _dropped_description(where, entry)) is not None
    ]


def _warn_dropped_once(dropped: list[str]) -> None:
    """Warn about dropped entries once per profile home per distinct set of rejections (see
    ``_WARNED_DROPPED_FINGERPRINTS``): one process serving several profiles warns each of them.
    The descriptions carry no entry values, so neither the log nor the set holds a credential."""
    from hermes_constants import hermes_home_key

    fingerprint = hashlib.sha256("\n".join([hermes_home_key(), *dropped]).encode()).hexdigest()
    if fingerprint in _WARNED_DROPPED_FINGERPRINTS:
        return
    _WARNED_DROPPED_FINGERPRINTS.add(fingerprint)
    noun = "entry" if len(dropped) == 1 else "entries"
    logger.warning(
        "Ignoring %d unusable fallback %s declared in config: %s. Each entry must be a "
        "mapping with non-empty 'provider' and 'model' keys; a string entry must be a "
        "{provider, model} mapping.",
        len(dropped), noun, "; ".join(dropped),
    )


def _iter_fallback_entries(key: str, raw: Any) -> list[dict[str, Any]]:
    entries: list[dict[str, Any]] = []
    dropped: list[str] = []
    for where, entry in _fallback_candidates(key, raw):
        if (description := _dropped_description(where, entry)) is not None:
            dropped.append(description)
            continue
        provider = str(entry.get("provider") or "").strip()
        model = str(entry.get("model") or "").strip()
        normalized = {**entry, "provider": provider, "model": model}
        base_url = _normalized_base_url(entry.get("base_url"))
        if base_url:
            normalized["base_url"] = base_url
        entries.append(normalized)
    if dropped:
        _warn_dropped_once(dropped)
    return entries


def _entry_identity(entry: dict[str, Any]) -> tuple[str, str, str]:
    return (
        _normalize_provider_id(str(entry.get("provider") or "").strip()),
        str(entry.get("model") or "").strip().lower(),
        _normalized_base_url(entry.get("base_url")).lower(),
    )


def _configured_base_url(provider: str, config: dict[str, Any] | None) -> str:
    """Endpoint *config* assigns *provider* in ``providers:``/``custom_providers:``, else ``""``.

    The runtime resolves an entry that omits ``base_url`` through this same
    named-custom lookup (``_resolve_named_custom_runtime``: the explicit
    base_url or the configured entry's), so for a named custom entry the
    configured endpoint is the route an empty base_url names. Built-in
    providers without a ``providers:`` override assign no endpoint here and
    stay ``""``: their runtime endpoint comes from the registry/env (discovery
    emits no ``api_url`` for built-in rows), which this config-only lookup
    must not guess at. No named endpoints in config at all: no lookup runs.
    """
    if not provider or not isinstance(config, dict):
        return ""
    providers = config.get("providers")
    customs = config.get("custom_providers")
    if not (isinstance(providers, dict) and providers) and not (
        isinstance(customs, list) and customs
    ):
        return ""
    # Pre-skip: the full lookup also resolves the name against registry/plugin
    # state (``_shadowed_by_builtin`` -> ``auth.resolve_provider``, tens of ms
    # for non-registry names) and normalizes every configured entry per call.
    # When no entry in the passed config even names this provider — alias-set
    # membership is the lookup's own first matcher test in both matchers — it
    # provably returns None, so don't pay for it on the per-turn hot path.
    requested_norm = provider.strip().lower().replace(" ", "-")
    try:
        from hermes_cli.providers import custom_provider_aliases

        alias_match = any(
            requested_norm in custom_provider_aliases(str(entry.get("name", "") or key), str(key))
            for key, entry in (providers or {}).items() if isinstance(entry, dict)
        ) or any(
            requested_norm in custom_provider_aliases(
                str(entry.get("name", "") or ""), str(entry.get("provider_key", "") or "")
            )
            for entry in (customs or []) if isinstance(entry, dict)
        )
    except Exception:
        logger.warning(
            "fallback endpoint pre-skip unavailable for %s; falling back to full lookup",
            provider, exc_info=True,
        )
        alias_match = True
    if not alias_match:
        return ""
    try:
        from hermes_cli.runtime_provider_custom import _get_named_custom_provider

        entry = _get_named_custom_provider(
            provider, config=config, resolve_credentials=False
        )
    except Exception:
        logger.warning(
            "named custom endpoint lookup unavailable for %s; "
            "falling back to unresolved empty base_url",
            provider, exc_info=True,
        )
        return ""
    return _normalized_base_url((entry or {}).get("base_url")).lower()


def _route_identity(
    entry: dict[str, Any], config: dict[str, Any] | None, cache: dict[str, str]
) -> tuple[str, str, str]:
    """``_entry_identity`` with an omitted base_url replaced by the endpoint *config*
    assigns its provider, when it assigns one (cached per provider in *cache*).

    An entry whose provider config assigns no endpoint keeps the empty base_url.
    In ``build_candidate_chain`` an unresolved empty seen first wildcards later
    explicit entries for the same provider/model (discovery spells the configured
    endpoint out for named custom rows, and built-in rows carry no api_url), but
    an unresolved empty seen later is kept behind an explicit entry: config-only
    resolution cannot prove it is the same route (built-in canonical endpoint vs
    an explicit proxy), and a duplicate slot is safer than swallowing a distinct
    candidate. Distinct non-empty endpoints always stay distinct.
    """
    identity = _entry_identity(entry)
    if identity[2]:
        return identity
    provider = str(entry.get("provider") or "").strip()
    if provider not in cache:
        cache[provider] = _configured_base_url(provider, config)
    configured = cache[provider]
    return (identity[0], identity[1], configured) if configured else identity


def get_fallback_chain(config: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Return the effective fallback chain merged across old and new config keys.

    ``fallback_providers`` remains the primary source of truth and keeps its order. Legacy
    ``fallback_model`` entries are appended afterwards unless they target the same
    route as an earlier entry: same resolved identity (see :func:`_route_identity`),
    so an entry omitting ``base_url`` dedups against one spelling out the endpoint
    config assigns its provider, while distinct explicit endpoints — and an
    unresolved omission — never swallow a later entry. An unresolved built-in
    omission and an explicit canonical-endpoint entry therefore both survive by
    design: resolving the registry/env canonical endpoint is out of this
    config-only scope, and keeping both is the conservative direction here (a
    duplicate slot, never a swallowed explicit route). The returned list always
    contains fresh dict copies.
    """
    config = config or {}
    chain: list[dict[str, Any]] = []
    seen: set[tuple[str, str, str]] = set()
    configured_cache: dict[str, str] = {}
    for key in ("fallback_providers", "fallback_model"):
        for entry in _iter_fallback_entries(key, config.get(key)):
            identity = _route_identity(entry, config, configured_cache)
            if identity not in seen:
                seen.add(identity)
                chain.append(entry)
    return chain


_AUTO_ROTATE_KEYS = ("auto_rotate", "allow_paid_metered", "max_rotations_per_turn", "auto_exclude")
_discover_failure_logged = False


def _parse_auto_rotate(config: dict[str, Any] | None) -> AutoRotateConfig:
    """Auto-rotate settings from the ``fallback:`` section (flat keys accepted too)."""
    from agent.model_limit_buckets import parse_auto_rotate_config

    cfg = config if isinstance(config, dict) else {}
    raw = cfg.get("fallback")
    if not isinstance(raw, dict) and any(key in cfg for key in _AUTO_ROTATE_KEYS):
        raw = cfg
    return parse_auto_rotate_config(raw, cfg.get("model_overrides"))


def _explicit_cost_values(entry: dict[str, Any]) -> list[float]:
    """Numeric ``cost.input``/``cost.output`` values explicitly present on a catalog entry."""
    cost = entry.get("cost")
    if not isinstance(cost, dict):
        return []
    values: list[float] = []
    for key in ("input", "output"):
        raw = cost.get(key)
        if isinstance(raw, bool) or not isinstance(raw, (int, float)):
            continue
        values.append(float(raw))
    return values


def _catalog_label(
    provider: str, model: str, base_url: str, config: dict[str, Any] | None,
) -> str | None:
    """Provisional catalog tier for a *verified* catalog hit only: local endpoint
    ``unlimited``; explicit zero cost ``limited``; priced ``paid_metered``.

    Gap-fill knowledge (`_default`/explicit overrides, builtin or declared
    metadata merged over the unknown-model base in `get_model_info`) carries
    no registry cost data and must never label a candidate — it returns
    ``None`` (unknown), as do a catalog miss and an entry with no explicit
    cost. The raw registry entry is read directly because `ModelInfo`
    collapses absent cost and explicit zero cost to the same `0.0`.
    """
    try:
        from agent.model_metadata import is_local_endpoint
        if base_url and is_local_endpoint(base_url):
            return "unlimited"
        from agent.models_dev import _find_model_entry, _get_provider_models
        models = _get_provider_models(provider, allow_network=False, config=config)
        entry = _find_model_entry(models, model, provider) if models is not None else None
    except Exception:
        logger.debug("catalog lookup unavailable for %s/%s", provider, model, exc_info=True)
        return None
    if not isinstance(entry, dict):
        return None
    costs = _explicit_cost_values(entry)
    if not costs:
        return None
    return "paid_metered" if any(value > 0 for value in costs) else "limited"


def _learned_applies(entry: LearnedEntry | None, now: float) -> bool:
    """Mirrors `classify_candidate`'s learned applicability at *now*."""
    if entry is None:
        return False
    if entry.window_expires_at is not None:
        return now < entry.window_expires_at
    return entry.benched_until is not None and entry.benched_until > now


def _merge_learned_entries(
    entries: list[LearnedEntry | None], now: float | None,
) -> LearnedEntry | None:
    """One entry for classification from precedence-ordered learned entries:
    label precedence from the first applicable entry, bench/reset always the
    longest future constraint across all entries.

    Primary (label/window) is the first applicable entry in the given order
    (resolved per-model, bare per-model, resolved bucket, bare bucket), else
    the first present — so an expired per-model entry cannot shadow an active
    bucket bench, and a short per-model bench cannot hide a longer bucket
    bench. `bench_scope` follows whichever entry contributes the maximum
    `benched_until`.
    """
    present = [entry for entry in entries if entry is not None]
    if not present:
        return None
    if len(present) == 1:
        return present[0]
    now_value = time.time() if now is None else float(now)
    primary = next((e for e in present if _learned_applies(e, now_value)), present[0])
    benched_until = max(
        (e.benched_until for e in present if e.benched_until is not None),
        default=None,
    )
    reset_at = max(
        (e.reset_at for e in present if e.reset_at is not None),
        default=None,
    )
    bench_entry = (
        max(present, key=lambda e: e.benched_until if e.benched_until is not None else float("-inf"))
        if benched_until is not None else primary
    )
    removed = any(e.removed_from_discovery for e in present if _learned_applies(e, now_value))
    return replace(
        primary, benched_until=benched_until, reset_at=reset_at, bench_scope=bench_entry.bench_scope,
        removed_from_discovery=removed,
    )


def _as_bucket_label(value: Any) -> Any:
    """Narrow a catalog label string to the classifier's literal label type."""
    from typing import cast

    from agent.model_limit_buckets import BucketLabel

    return cast("BucketLabel | None", value)


def bucket_view_for_entry(
    entry: dict[str, Any], *, config: dict[str, Any] | None,
    learned: Mapping[str, LearnedEntry] | None = None,
    curated: bool = False, now: float | None = None,
) -> BucketView:
    """The one classification path for a chain entry: pin > learned > catalog > unknown.

    Learned lookup merges the per-model and bucket-wide entries
    (:func:`_merge_learned_entries`): label precedence from the applicable
    entry, but the longest future bench/reset across both always surfaces,
    so an expired or short per-model entry can never shadow a bucket bench.
    Catalog and capability lookups are cache-only (``allow_network``
    defaults False) and degrade to ``None`` on any failure; the bench/label
    the turn walk needs (Task 4) comes from this view alone, never from
    scope helpers re-run here.
    """
    from agent.model_limit_buckets import (
        classify_candidate, learned_entry_id, make_bucket_key, manual_pin_for,
        resolve_candidate_bucket_key,
    )

    cfg = config if isinstance(config, dict) else {}
    safe_entry = entry if isinstance(entry, dict) else {}
    provider = str(safe_entry.get("provider") or "").strip()
    model = str(safe_entry.get("model") or "").strip()
    # One shared key builder (writes and views): resolves this entry's base_url
    # and credential fingerprint pre-bind exactly as a live agent on this route
    # would carry them. The bare (empty base/fingerprint) key is also consulted
    # below so entries learned before resolution existed still merge.
    key = resolve_candidate_bucket_key(safe_entry)
    base_url = key.base_url

    learned_entry = None
    if learned:
        bare_key = make_bucket_key(provider, model, "")
        learned_entry = _merge_learned_entries(
            [
                learned.get(learned_entry_id(key, "per-model")),
                learned.get(learned_entry_id(bare_key, "per-model")),
                learned.get(learned_entry_id(key, "per-account")),
                learned.get(learned_entry_id(bare_key, "per-account")),
            ],
            now,
        )

    capabilities = None
    if provider and model:
        try:
            from agent.models_dev import get_model_capabilities
            capabilities = get_model_capabilities(provider, model, config=cfg)
        except Exception:
            logger.debug("model capabilities unavailable for %s/%s", provider, model, exc_info=True)

    catalog_label = (
        _catalog_label(provider, model, base_url, cfg) if provider and model else None
    )
    view = classify_candidate(
        key,
        pin=manual_pin_for(cfg.get("model_overrides"), provider, model),
        learned=learned_entry,
        catalog_label=_as_bucket_label(catalog_label),
        capabilities=capabilities,
        now=now,
    )
    return replace(view, curated=curated)


def discover_credentialed_candidates(config: dict[str, Any] | None) -> list[dict[str, Any]]:
    """Every model on every credentialed provider, as ``{provider, model, base_url?}``.

    Reuses the picker enumeration (:func:`hermes_cli.model_switch.list_authenticated_providers`,
    i.e. providers with usable credentials) in its cache-only mode: this runs at
    fallback-activation time, so it never probes live endpoints — saved custom
    endpoints contribute their configured models and ``api_url``. Any failure
    degrades to ``[]`` (logged once per process), leaving the curated chain.
    Provider ids are Hermes slugs (the ``--provider`` space), not models.dev ids.
    """
    global _discover_failure_logged
    cfg = config if isinstance(config, dict) else {}
    _model_section = cfg.get("model")
    model_cfg: dict[str, Any] = _model_section if isinstance(_model_section, dict) else {}
    _catalog_section = cfg.get("model_catalog")
    catalog_cfg: dict[str, Any] = _catalog_section if isinstance(_catalog_section, dict) else {}
    try:
        from hermes_cli.model_catalog import offline_catalog_reads
        from hermes_cli.model_switch import list_authenticated_providers
        # Discovery runs inside a turn's failure path: catalog reads stay on the local cache
        # so enumerating credentialed providers never opens a socket (#PR140).
        with offline_catalog_reads():
            rows = list_authenticated_providers(
                current_provider=str(model_cfg.get("provider") or ""),
                current_base_url=str(model_cfg.get("base_url") or ""),
                current_model=str(model_cfg.get("default") or ""),
                user_providers=cfg.get("providers") if isinstance(cfg.get("providers"), dict) else None,
                custom_providers=(
                    cfg.get("custom_providers") if isinstance(cfg.get("custom_providers"), list) else None
                ),
                excluded_providers=(
                    catalog_cfg.get("excluded_providers")
                    if isinstance(catalog_cfg.get("excluded_providers"), list) else None
                ),
                probe_custom_providers=False,
                non_blocking_catalogs=True,
            )
    except Exception:
        if not _discover_failure_logged:
            _discover_failure_logged = True
            logger.error(
                "credentialed candidate discovery failed; "
                "degrading to the curated fallback chain only",
                exc_info=True,
            )
        return []
    entries: list[dict[str, Any]] = []
    for row in rows or []:
        if not isinstance(row, dict):
            continue
        provider = str(row.get("slug") or "").strip()
        if not provider:
            continue
        base_url = _normalized_base_url(row.get("api_url"))
        raw_models = row.get("models")
        if not isinstance(raw_models, (list, tuple)):
            continue
        for raw_model in raw_models:
            model = str(raw_model).strip()
            if not model:
                continue
            entry: dict[str, Any] = {"provider": provider, "model": model}
            if base_url:
                entry["base_url"] = base_url
            entries.append(entry)
    return entries


def _provider_model_key(provider: str, model: str) -> str:
    return f"{_normalize_provider_id(provider)}/{model}"


# Representative discovered candidates kept per quota bucket (provider +
# route + credential) in the auto pool; see build_candidate_chain.
_DISCOVERED_PER_BUCKET_LIMIT = 3


def _auto_exclude_keys(auto_exclude: tuple[str, ...]) -> set[str]:
    keys: set[str] = set()
    for raw in auto_exclude:
        if not isinstance(raw, str):
            continue
        provider, sep, model = raw.partition("/")
        provider, model = provider.strip(), model.strip()
        if sep and provider and model:
            keys.add(_provider_model_key(provider, model))
    return keys


def build_candidate_chain(
    config: dict[str, Any] | None, discovered: list[dict[str, Any]],
    *, learned: Mapping[str, LearnedEntry] | None = None,
    now: float | None = None,
) -> list[dict[str, Any]]:
    """Curated chain first, then auto-discovered candidates in tier order.

    Curated entries are never filtered (tier, the paid gate, and
    ``auto_exclude`` apply to discovery only — curation is consent).
    Discovered entries are ordered by ``TIER_ORDER`` (stable within a tier),
    ``paid_metered`` auto entries require ``allow_paid_metered``, entries with
    an active ``removed_from_discovery`` learned entry are excluded (curated
    entries are kept regardless), and
    ``auto_exclude`` matches the exact ``provider/model`` string with the
    provider normalized. Capability and active-bench filtering is the walk's
    job (Task 4), not chain building. ``auto_rotate=False`` or an empty
    discovered pool returns exactly the legacy curated chain.
    """
    from agent.model_limit_buckets import TIER_ORDER

    curated = get_fallback_chain(config)
    auto_cfg = _parse_auto_rotate(config)
    if not auto_cfg.auto_rotate or not discovered:
        return curated
    excluded = _auto_exclude_keys(auto_cfg.auto_exclude)
    # O(1) route index over resolved identities (:func:`_route_identity`):
    # exact identities, plus (provider, model) keys seen with an unresolved
    # (empty) base_url. An identity is a duplicate when it is exact, or its
    # (provider, model) was seen unresolved (an unresolved entry seen first
    # wildcards later explicit endpoints for that pair). The converse does not
    # hold: an unresolved discovered entry behind an explicit seen entry is
    # kept, since config-only resolution cannot prove it is the same route
    # (built-in canonical vs explicit proxy). Distinct non-empty endpoints
    # never match.
    configured_cache: dict[str, str] = {}
    exact: set[tuple[str, str, str]] = set()
    unresolved_pm: set[tuple[str, str]] = set()

    def _remember(identity: tuple[str, str, str]) -> None:
        exact.add(identity)
        if not identity[2]:
            unresolved_pm.add(identity[:2])

    for entry in curated:
        _remember(_route_identity(entry, config, configured_cache))
    tier_index = {label: index for index, label in enumerate(TIER_ORDER)}
    ranked: list[tuple[int, dict[str, Any]]] = []
    for entry in _iter_fallback_entries("discovered", discovered):
        identity = _route_identity(entry, config, configured_cache)
        if identity in exact or identity[:2] in unresolved_pm:
            continue
        if _provider_model_key(entry["provider"], entry["model"]) in excluded:
            continue
        view = bucket_view_for_entry(entry, config=config, learned=learned, now=now)
        if view.removed_from_discovery:
            continue
        if view.label == "paid_metered" and not auto_cfg.allow_paid_metered:
            continue
        # Remembered only once the entry enters the chain: the filters above
        # are per-entry checks with no dependence on the index, and a filtered
        # entry must not block a later twin at a distinct endpoint (its bucket
        # label is base_url-sensitive). An exact duplicate re-filters
        # identically, including the provider/model-key exclude above.
        _remember(identity)
        ranked.append((tier_index.get(view.label, len(TIER_ORDER)), entry))
    ranked.sort(key=lambda item: item[0])  # stable: discovery order kept within a tier
    # Cap representatives per quota bucket: same provider+route+credential
    # shares one quota bucket, so walking its whole model catalog adds calls
    # without adding buckets (spec: bucket is the exhaustion unit). Curated
    # entries above are never capped.
    from agent.model_limit_buckets import fingerprint_credential

    capped: list[dict[str, Any]] = []
    per_bucket: dict[tuple[str, str, str], int] = {}
    for _, entry in ranked:
        bkey = (
            str(entry.get("provider") or "").strip().lower(),
            str(entry.get("base_url") or "").strip().rstrip("/").lower(),
            fingerprint_credential(entry.get("api_key") if isinstance(entry.get("api_key"), str) else None),
        )
        if per_bucket.get(bkey, 0) >= _DISCOVERED_PER_BUCKET_LIMIT:
            continue
        per_bucket[bkey] = per_bucket.get(bkey, 0) + 1
        capped.append(entry)
    return curated + capped



def apply_fallback_chain_to_agent(agent: Any, chain: list | None) -> None:
    """Keep a cached agent's fallback chain aligned with current config.

    Skips the rewrite while a cooldown holds the agent on an activated fallback provider
    (``restore_primary_runtime`` owns that lifecycle); otherwise replaces the chain so
    mid-uptime ``fallback_providers`` edits apply without a restart.

    When primary is active (or cooldown expired), replace the chain so mid-uptime ``fallback_providers``
    edits take effect without requiring a gateway restart (#60955).

    Lives here, not on ``GatewayRunner``: the classic CLI calls it on every turn, and importing
    ``gateway.run`` for it cost the first Enter of every chat ~100 ms.
    """
    if agent is None:
        return
    new_chain = list(chain or [])
    rate_limited_until = getattr(agent, "_rate_limited_until", 0) or 0
    if getattr(agent, "_fallback_activated", False) and rate_limited_until > hermes_time.deadline_clock():
        return
    old_chain = list(getattr(agent, "_fallback_chain", []) or [])
    agent._fallback_chain = new_chain
    agent._fallback_model = new_chain[0] if new_chain else None
    if not getattr(agent, "_fallback_activated", False):
        agent._fallback_index = 0
    # A config edit means the user changed something — drop the session-scoped unavailability
    # memo so re-configured entries (e.g. credentials added mid-uptime) get retried. Only on real
    # content change, so the per-message no-op refresh keeps the memo's rate-limiting benefit.
    # See #60955.
    if new_chain != old_chain:
        unavailable = getattr(agent, "_unavailable_fallback_keys", None)
        if unavailable:
            unavailable.clear()


def scoped_fallback_chain(
    inherited: list[dict[str, Any]] | None, declared: Any, *, pinned: bool, owner: str,
    config: dict[str, Any] | None = None,
) -> list[dict[str, Any]] | None:
    """Fallback chain for a route owner that can pin its own primary (delegated child, cron job).

    A pinned owner (explicit provider, endpoint or model) never borrows the *inherited* chain: the
    operator chose that route, and a chain entry is a different provider and usually a different
    model. Predictability beats liveness for an explicit pin. An unpinned owner inherits the chain
    when *declared* is absent/None. An explicit ``[]`` disables fallback either way; any other
    *declared* value is the owner's own chain, normalized by :func:`get_fallback_chain` (malformed
    entries are dropped; nothing usable left falls back to the pinned/inherited default).

    *config* supplies only its ``providers:``/``custom_providers:`` sections, so a declared
    entry omitting ``base_url`` resolves against the endpoint config assigns its provider
    (:func:`_route_identity`) instead of deduping unresolved-exact. Without *config* the
    declared chain dedups exactly as before this resolution existed. Other config keys are
    never consulted: the owner's declared list stays the only chain source.
    """
    default = None if pinned else (inherited or None)
    if declared is None:
        return default
    if declared == []:
        return None
    chain_config: dict[str, Any] = {"fallback_providers": declared}
    if isinstance(config, dict):
        for section in ("providers", "custom_providers"):
            if section in config:
                chain_config[section] = config[section]
    normalized = get_fallback_chain(chain_config)
    if not normalized:
        logger.warning("%s fallback_providers has no usable routes; using the %s default",
                       owner, "pinned" if pinned else "inherited")
    return normalized or default
