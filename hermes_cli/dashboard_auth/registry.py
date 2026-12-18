"""Module-level registry for DashboardAuthProvider instances. Plugins call ``register_provider``
via the plugin context hook at startup; the auth gate iterates ``list_providers()`` and uses
``get_provider`` to dispatch on the session's ``provider`` field.

Storage, the per-profile overlays and the plugin snapshot/restore pair are the shared
:class:`agent.provider_registry.ProviderRegistry`. Registration, lookup and listing keep their own
contract below: names are exact (no normalization), a duplicate raises, and lists keep
registration order.

Every write path admits a provider the same way: ``provider.name`` is read exactly once, must be a
non-empty string, and that string is the registry key from then on. Consumers that advertise,
dispatch on, or record a provider's name use that key (:func:`list_provider_entries` and its filtered
siblings), never a later read of ``provider.name``, which a provider may change after admission."""
from __future__ import annotations

import logging
from typing import List, NamedTuple, Optional

from agent.provider_registry import ProviderRegistry, exact_key
from hermes_constants import hermes_home_key, normalize_scope
from hermes_cli.dashboard_auth.base import DashboardAuthProvider, assert_protocol_compliance

_log = logging.getLogger(__name__)
_registry: ProviderRegistry[DashboardAuthProvider] = ProviderRegistry(
    label="Dashboard-auth", provider_cls=DashboardAuthProvider, logger=_log, normalize=exact_key,
)
# Bound by hand rather than via ``export()``: register/get/list below keep this registry's own
# contract, so only the storage and the snapshot/restore pair come from the shared engine.
_providers = _registry._providers
_scoped_providers = _registry._scoped_providers
_lock = _registry._lock
_target = _registry._target
snapshot_registration = _registry.snapshot_registration
restore_registration = _registry.restore_registration


def _merged(scope: Optional[str] = None) -> dict[str, DashboardAuthProvider]:
    """Lock-free merge for callers already holding ``_lock``."""
    providers = dict(_providers)
    providers.update(_scoped_providers.get(hermes_home_key(scope), {}))
    return providers


def _admit(provider: DashboardAuthProvider) -> str:
    """The one stable key ``provider`` registers under. ``provider.name`` is read once here and the
    returned string is used for every later step, so a name that changes between reads cannot pass
    the duplicate check as one name and land as another. Raises ``TypeError`` on protocol violation
    and ``ValueError`` on a name that is not a non-empty string."""
    assert_protocol_compliance(type(provider))
    raw = provider.name
    # A plain str, checked as one: a subclass cannot redefine equality, hashing or emptiness.
    key = str.__str__(raw) if isinstance(raw, str) else ""
    if not key:
        raise ValueError(f"dashboard-auth provider .name must be a non-empty string, got {type(raw).__name__}")
    return key


def _log_registered(kind: str, name: str, provider: DashboardAuthProvider) -> None:
    _log.info("dashboard-auth: registered %s%r (%s)", kind, name, provider.display_name)


def register_provider(provider: DashboardAuthProvider, *, scope: Optional[str] = None) -> None:
    """Register in the global map, or in ``scope``'s overlay. Raises ``TypeError`` on protocol
    violation, ``ValueError`` on a duplicate name or one that is not a non-empty string."""
    name = _admit(provider)
    with _lock:
        scope = normalize_scope(scope)
        target = _target(scope, create=True)
        effective = target if scope is None else _merged(scope)
        if name in effective:
            raise ValueError(f"dashboard-auth provider already registered: {name!r}")
        target[name] = provider
    _log_registered("provider ", name, provider)


def get_provider(name: str, *, scope: Optional[str] = None) -> Optional[DashboardAuthProvider]:
    """Return the registered provider for ``name``, or None if unknown."""
    with _lock:
        return _merged(scope).get(name)


class ProviderEntry(NamedTuple):
    """A registered provider and its registry key: the one name Hermes advertises, dispatches on and
    records. ``provider.name`` is read once at admission; a later read may answer something else."""
    name: str
    provider: DashboardAuthProvider


def list_provider_entries(*, scope: Optional[str] = None) -> list[ProviderEntry]:
    """Every registration as ``(registry key, provider)``, in registration order."""
    with _lock:
        return [ProviderEntry(name, provider) for name, provider in _merged(scope).items()]


def list_token_entries() -> list[ProviderEntry]:
    """:func:`list_provider_entries` for providers with ``supports_token`` True."""
    return [e for e in list_provider_entries() if getattr(e.provider, "supports_token", False)]


def list_session_entries() -> list[ProviderEntry]:
    """:func:`list_provider_entries` for providers with ``supports_session`` True."""
    return [e for e in list_provider_entries() if getattr(e.provider, "supports_session", True)]


def list_interactive_entries() -> list[ProviderEntry]:
    """:func:`list_session_entries` for providers with ``interactive_login`` True."""
    return [e for e in list_session_entries() if getattr(e.provider, "interactive_login", True)]


def list_providers(*, scope: Optional[str] = None) -> list[DashboardAuthProvider]:
    """All registered providers, in registration order. Name them by :func:`list_provider_entries`."""
    return [e.provider for e in list_provider_entries(scope=scope)]


def list_token_providers() -> list[DashboardAuthProvider]:
    """Providers with ``supports_token`` True, in registration order. The ``token_auth`` seam
    consults only these, so OAuth/password-only providers are never asked to ``verify_token``;
    empty => a token-authable route fails closed (401)."""
    return [e.provider for e in list_token_entries()]


def list_session_providers() -> list[DashboardAuthProvider]:
    """Providers with ``supports_session`` True (interactive cookie sessions); the login page,
    /auth/login and the gate's verify/refresh loops use only these."""
    return [e.provider for e in list_session_entries()]


def list_interactive_providers() -> list[DashboardAuthProvider]:
    """Session providers that offer a sign-in flow (``interactive_login`` True). Every login
    surface — the login page, ``/api/auth/providers``, auto-SSO, native authorize selection and
    chooser, the ``native_pkce`` advertisement — uses these (through :func:`list_interactive_entries`
    wherever a name is shown or sent); the verify/refresh loops keep the session providers, so a
    provisioned-credential provider still authenticates."""
    return [e.provider for e in list_interactive_entries()]


def register_global_provider(provider: DashboardAuthProvider) -> str:
    """Register a host-owned provider in the process-global slot (upsert). The registry is shared
    across every profile one dashboard process serves, so these outlive any per-home plugin
    manager: always targets ``_providers`` (never a per-home overlay) and *replaces* a same-name
    entry instead of raising, so a forced plugin re-discovery (e.g. after a password change)
    rotates the provider in place. Pairs with ``unregister_global_provider``.

    Pairs with ``unregister_global_provider`` for teardown of the exact object still current (#91701).
    Returns the registry key (``provider.name`` as read once at admission); raises like
    :func:`register_provider`, except that a same-name entry is replaced.
    """
    name = _admit(provider)
    with _lock:
        _providers[name] = provider
    _log_registered("global provider ", name, provider)
    return name


def unregister_global_provider(name: str, provider: DashboardAuthProvider) -> bool:
    """Remove a global registration if ``provider`` is still current (a stale handle whose
    provider was already replaced never clears the live one)."""
    with _lock:
        if _providers.get(name) is provider:
            _providers.pop(name, None)
            return True
    return False


_refreshed_plugin_providers: dict[str, dict[str, DashboardAuthProvider]] = {}


def _is_auth_plugin_disabled(plugin_key: str, loaded, disabled: set[str], all_keys: frozenset[str]) -> bool:
    """Match ``plugins.disabled`` entries using the loader's own canonical identity rules."""
    from hermes_cli.plugin_identity import keyed_identity, plugin_listed

    name = getattr(getattr(loaded, "manifest", None), "name", "")
    return plugin_listed(keyed_identity(plugin_key, name, all_keys), disabled)


def _owned_auth_handles(manager, plugin_key: str) -> list:
    """Active ``dashboard_auth_provider`` handles recorded in ``manager._ownership_ledger``."""
    lock = getattr(manager, "_discovery_lock", None)
    if lock is not None:
        with lock:
            entries = list((getattr(manager, "_ownership_ledger", None) or {}).get(plugin_key, ()))
    else:
        entries = list((getattr(manager, "_ownership_ledger", None) or {}).get(plugin_key, ()))
    return [
        reg for reg in entries
        if getattr(reg, "kind", None) == "dashboard_auth_provider" and getattr(reg, "active", True)
    ]


def _dispose_owned_auth_handles(owned_handles: list, registered: dict[str, DashboardAuthProvider]) -> None:
    """Dispose prior ownership-ledger handles, preserving any same-instance re-registration."""
    for reg in owned_handles:
        new_obj = registered.get(getattr(reg, "key", ""))
        reg.dispose()
        if new_obj is not None:
            with _lock:
                if _providers.get(new_obj.name) is not new_obj:
                    _providers[new_obj.name] = new_obj


def _track_refreshed_handles(manager, loaded, registered: dict[str, DashboardAuthProvider]) -> None:
    """Record refreshed auth providers back into ``manager._ownership_ledger`` when possible."""
    manifest = getattr(loaded, "manifest", None)
    track = getattr(manager, "_track_registration", None)
    if manifest is None or not callable(track) or not registered:
        return
    lock = getattr(manager, "_discovery_lock", None)
    if lock is not None:
        with lock:
            for prov_name, prov_obj in registered.items():
                track(
                    manifest, "dashboard_auth_provider", prov_name,
                    lambda n=prov_name, p=prov_obj: unregister_global_provider(n, p),
                    persistent=True,
                )
    else:
        for prov_name, prov_obj in registered.items():
            track(
                manifest, "dashboard_auth_provider", prov_name,
                lambda n=prov_name, p=prov_obj: unregister_global_provider(n, p),
                persistent=True,
            )


def _refresh_one_auth_plugin(
    manager,
    plugin_key: str,
    loaded,
    disabled: set[str],
    all_keys: frozenset[str],
) -> None:
    """Re-evaluate a single bundled ``dashboard_auth/*`` plugin without touching other plugins."""
    owned_handles = _owned_auth_handles(manager, plugin_key)
    prev_refreshed = dict(_refreshed_plugin_providers.get(plugin_key, ()))
    if _is_auth_plugin_disabled(plugin_key, loaded, disabled, all_keys):
        from hermes_cli.dashboard_auth import listener_client

        for reg in owned_handles:
            reg.dispose()
        for prov_name, prov_obj in prev_refreshed.items():
            unregister_global_provider(prov_name, prov_obj)
        _refreshed_plugin_providers.pop(plugin_key, None)
        listener_client.clear_offer(plugin_key)
        return
    module = getattr(loaded, "module", None)
    if module is None:
        manifest = getattr(loaded, "manifest", None)
        load_plugin = getattr(manager, "_load_plugin", None)
        if manifest is not None and callable(load_plugin) and not getattr(loaded, "load_failed", False):
            lock = getattr(manager, "_discovery_lock", None)
            if lock is not None:
                with lock:
                    load_plugin(manifest)
            else:
                load_plugin(manifest)
        return
    register_fn = getattr(module, "register", None)
    if not callable(register_fn):
        return
    registered: dict[str, DashboardAuthProvider] = {}

    class _RefreshCtx:
        def register_dashboard_auth_provider(self, provider: DashboardAuthProvider) -> None:
            register_global_provider(provider)
            registered[provider.name] = provider

    try:
        register_fn(_RefreshCtx())
    except Exception:  # health: allow BLE001 -- one broken auth plugin must not block sibling providers or crash reload
        _log.warning("dashboard-auth: refresh of %s failed", plugin_key, exc_info=True)
        return
    _dispose_owned_auth_handles(owned_handles, registered)
    for prov_name, prov_obj in prev_refreshed.items():
        if registered.get(prov_name) is not prov_obj:
            unregister_global_provider(prov_name, prov_obj)
    _track_refreshed_handles(manager, loaded, registered)
    if registered:
        _refreshed_plugin_providers[plugin_key] = registered
    else:
        _refreshed_plugin_providers.pop(plugin_key, None)


def refresh_dashboard_auth_providers() -> None:
    """Refresh ONLY bundled ``dashboard_auth/*`` providers from current config/env.

    Unlike ``discover_plugins(force=True)``, never unloads or re-discovers non-auth plugins
    (platforms, tools, hooks, memory) while turns are active. Safe to call off the event loop
    before hot-starting or reconfiguring the Webapp listener.
    """
    from hermes_cli.config import load_config_readonly
    from hermes_cli.dashboard_auth import listener_client
    from hermes_cli.plugins import discover_plugins, get_plugin_manager

    manager = get_plugin_manager()
    if not getattr(manager, "_discovered", False):
        discover_plugins(force=False)
    disabled: set[str]
    try:
        cfg = load_config_readonly()
        disabled = {str(item) for item in ((cfg.get("plugins") or {}).get("disabled") or ())}
    except Exception:  # health: allow BLE001 -- unreadable config falls back to no extra disabled plugins
        _log.debug("dashboard-auth refresh: could not read plugins.disabled", exc_info=True)
        disabled = set()
    plugins = dict(getattr(manager, "_plugins", {}) or {})
    all_keys = frozenset(plugins)
    with listener_client.paused():
        for plugin_key, loaded in plugins.items():
            if not plugin_key.startswith("dashboard_auth/"):
                continue
            _refresh_one_auth_plugin(manager, plugin_key, loaded, disabled, all_keys)


clear_providers = _registry.reset_for_tests  # Test-only: drop all registrations.
