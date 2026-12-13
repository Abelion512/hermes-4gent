"""Unified provider catalog — one source of truth for the provider universe.

The provider list shown by ``hermes model`` (CLI/TUI) and the desktop Settings → Providers tabs
(Accounts + API keys) **must be the same set**; providers added after those lists were written
silently went missing from the GUI. ``auth_type`` / ``api_key_env_vars`` / ``base_url_env_var``
come from :data:`hermes_cli.auth.PROVIDER_REGISTRY` (credential truth); ``display_name`` /
``description`` / ``signup_url`` from the provider's :class:`providers.base.ProviderProfile`, falling
back to the ``CANONICAL_PROVIDERS`` entry's ``label`` / ``tui_desc`` and the ``OPTIONAL_ENV_VARS``
signup URL (many profiles leave these blank, and openai-api, tencent-tokenplan, xai-oauth have no
profile at all — the fallbacks are load-bearing).
"""

from __future__ import annotations

import threading
import time
from dataclasses import dataclass

# Auth types that authenticate via an account / sign-in flow rather than a pasted API key; these
# route to the desktop "Accounts" tab, everything else (api_key, and aws_sdk configured via
# AWS_REGION/AWS_PROFILE) to "API keys". Mirrors the auth_type strings in PROVIDER_REGISTRY and
# ProviderProfile: external_process = a spawned CLI that owns its own login (e.g. an ACP agent).
_ACCOUNTS_AUTH_TYPES: frozenset[str] = frozenset(
    {"oauth_device_code", "oauth_external", "oauth_minimax", "external_process"}
)


@dataclass(frozen=True)
class ProviderDescriptor:
    """One provider, as seen by every surface (CLI picker + both GUI tabs)."""

    slug: str                      # canonical id, e.g. "openai-codex"
    label: str                     # human display name
    description: str               # one-line description
    auth_type: str                 # api_key | oauth_* | external_process | aws_sdk
    tab: str                       # "keys" | "accounts"
    api_key_env_vars: tuple[str, ...]  # credential env vars (may be empty)
    base_url_env_var: str          # base-URL override env var (may be "")
    signup_url: str                # signup / console URL (may be "")
    order: int                     # CANONICAL_PROVIDERS index — mirrors `hermes model`


def tab_for_auth_type(auth_type: str) -> str:
    """Return the desktop tab ("keys"|"accounts") a provider's auth maps to."""
    return "accounts" if auth_type in _ACCOUNTS_AUTH_TYPES else "keys"


def _is_url_var(name: str) -> bool:
    return name.endswith("_BASE_URL") or name.endswith("_URL")


def _split_env_vars(env_vars: tuple[str, ...]) -> tuple[tuple[str, ...], str]:
    """Split a profile's ``env_vars`` into (api_key_vars, base_url_var)."""
    return tuple(v for v in env_vars if not _is_url_var(v)), next((v for v in env_vars if _is_url_var(v)), "")


def _safe_import(module: str, attr: str, default):
    """Import ``attr`` from ``module``; ``default`` on ANY failure — this module is on the import
    path of the web server and the CLI, and a provider-plugin import error must never blank the
    whole catalog."""
    try:
        return getattr(__import__(module, fromlist=[attr]), attr)
    except Exception:
        return default


_CATALOG_LOCK = threading.Lock()
# One built catalog and the provider-universe tag it was built from. The tag is the registry's slug
# set plus the discovered profiles: a provider plugin that registers, enables or disappears changes
# it, so a stale catalog cannot outlive the plugin that shaped it.
_catalog_cache: tuple[tuple, list[ProviderDescriptor]] | None = None
_catalog_cache_gen = 0

# The tag itself is cached for a moment. Computing it walks every provider plugin's home layer,
# which stats plugin directories, and /api/env asks for it on EVERY request (plus the desktop's
# settings polls), so the walk landed on the hot path of a route that only reads a file. Two
# seconds keeps a plugin install visible within one poll without paying the walk per request;
# invalidate_provider_catalog_cache() still drops it immediately.
_UNIVERSE_TAG_TTL_SECONDS = 2.0
# (monotonic stamp, generation it was computed under, the tag)
_universe_tag_cache: tuple[float, int, tuple] | None = None


def invalidate_provider_catalog_cache() -> None:
    """Drop the built catalog and its universe tag. Called where the provider universe changes
    under a running server: a plugin install/enable/disable and a saved provider config."""
    global _catalog_cache, _catalog_cache_gen, _universe_tag_cache
    with _CATALOG_LOCK:
        _catalog_cache = None
        _universe_tag_cache = None
        _catalog_cache_gen += 1


def provider_catalog_generation() -> int:
    """Counter bumped by :func:`invalidate_provider_catalog_cache`; a cache built from the catalog can
    key on it instead of holding a reference to this module."""
    with _CATALOG_LOCK:
        return _catalog_cache_gen


def _provider_universe_tag() -> tuple:
    """Identity of the providers a build would see, reused for ``_UNIVERSE_TAG_TTL_SECONDS``.

    The walk behind :func:`_compute_provider_universe_tag` (``list_providers()`` → the bound home
    layer's plugin-dir stats) is cheap on an idle box but ran on every ``provider_catalog()`` call,
    which is every /api/env request. The short TTL bounds staleness; the catalog generation this
    cache is keyed on drops it the moment :func:`invalidate_provider_catalog_cache` runs."""
    global _universe_tag_cache
    generation = provider_catalog_generation()
    now = time.monotonic()
    with _CATALOG_LOCK:
        cached = _universe_tag_cache
    if (cached is not None and cached[1] == generation
            and now - cached[0] < _UNIVERSE_TAG_TTL_SECONDS):
        return cached[2]
    tag = _compute_provider_universe_tag()
    with _CATALOG_LOCK:
        _universe_tag_cache = (time.monotonic(), generation, tag)
    return tag


def _compute_provider_universe_tag() -> tuple:
    """Cheap identity of the providers a build would see (no descriptor work)."""
    registry = _safe_import("hermes_cli.auth", "PROVIDER_REGISTRY", {})
    try:
        from providers import list_providers
        profiles = tuple(sorted(p.name for p in list_providers()))
    except Exception:  # health: allow BLE001 -- an unreadable profile set is its own tag
        profiles = ()
    return (tuple(sorted(registry)), profiles)


def provider_catalog() -> list[ProviderDescriptor]:
    """One descriptor per provider in the ``hermes model`` universe (:data:`CANONICAL_PROVIDERS`,
    auto-extended by provider plugins). Auth/env from ``PROVIDER_REGISTRY``; display metadata from
    ``ProviderProfile`` with canonical/env fallbacks so profile-less providers still resolve.

    Built once and kept until the provider universe moves (:func:`_provider_universe_tag`) or
    :func:`invalidate_provider_catalog_cache` runs: /api/env asks for it on every request, and building
    it walks every provider's profile, registry entry and overlay."""
    global _catalog_cache
    tag = _provider_universe_tag()
    with _CATALOG_LOCK:
        cached = _catalog_cache
    if cached is not None and cached[0] == tag:
        return list(cached[1])
    built = _build_provider_catalog()
    with _CATALOG_LOCK:
        _catalog_cache = (tag, built)
    return list(built)


def _build_provider_catalog() -> list[ProviderDescriptor]:
    """The uncached build behind :func:`provider_catalog`."""
    from hermes_cli.models_catalog_static import listed_canonical_providers
    PROVIDER_REGISTRY = _safe_import("hermes_cli.auth", "PROVIDER_REGISTRY", {})
    OPTIONAL_ENV_VARS = _safe_import("hermes_cli.config", "OPTIONAL_ENV_VARS", {})
    # Overlays carry auth_type for providers with no registry/profile entry — notably the ``moa``
    # virtual provider (auth_type "virtual"), which has no credential and no network endpoint.
    HERMES_OVERLAYS = _safe_import("hermes_cli.providers", "HERMES_OVERLAYS", {})
    try:
        from providers import list_providers
        profiles = {p.name: p for p in list_providers()}
    except Exception:
        profiles = {}
    out: list[ProviderDescriptor] = []
    for order, entry in enumerate(listed_canonical_providers()):
        slug = entry.slug
        cfg = PROVIDER_REGISTRY.get(slug)
        prof = profiles.get(slug)
        overlay = HERMES_OVERLAYS.get(slug)
        # auth_type: registry is authoritative; then profile, then overlay (moa → "virtual"), then api_key.
        auth_type = ((cfg.auth_type if cfg else "") or (prof.auth_type if prof else "")
                     or (overlay.auth_type if overlay else "") or "api_key")
        # Credential env vars: registry first (already normalized), else derived from the profile.
        if cfg and cfg.api_key_env_vars:
            api_key_vars, base_url_var = tuple(cfg.api_key_env_vars), cfg.base_url_env_var or ""
        elif prof and prof.env_vars:
            api_key_vars, base_url_var = _split_env_vars(tuple(prof.env_vars))
        else:
            api_key_vars, base_url_var = (), ""
        label = (prof.display_name if prof else "") or entry.label or slug
        signup_url = (prof.signup_url if prof else "") or ""
        if not signup_url and api_key_vars:
            signup_url = (OPTIONAL_ENV_VARS.get(api_key_vars[0]) or {}).get("url") or ""
        out.append(
            ProviderDescriptor(
                slug=slug, label=label, description=(prof.description if prof else "") or entry.tui_desc or label,
                auth_type=auth_type, tab=tab_for_auth_type(auth_type), api_key_env_vars=api_key_vars,
                base_url_env_var=base_url_var, signup_url=signup_url, order=order,
            )
        )
    return out


def provider_catalog_by_slug() -> dict[str, ProviderDescriptor]:
    """Convenience: the catalog keyed by slug."""
    return {d.slug: d for d in provider_catalog()}
