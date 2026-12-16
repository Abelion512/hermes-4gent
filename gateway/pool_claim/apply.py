"""Apply a persisted pool claim on the running gateway's event loop, without a restart."""
from __future__ import annotations

import asyncio
import logging
import threading
from typing import Any

logger = logging.getLogger(__name__)


async def _swap_cron_scheduler(runner: Any) -> None:
    """The external scheduler needs a login, so slots boot on the built-in ticker."""
    from cron.scheduler_provider import effective_cron_scheduler
    from gateway.run import _await_thread_exit, _cron_tick_profile_homes
    from gateway.run_bootstrap import _start_cron_ticker
    from tui_gateway.launch_profile_policy import launch_profile_scope_if_multiplexed

    homes = _cron_tick_profile_homes(runner.config)
    with launch_profile_scope_if_multiplexed():
        provider = effective_cron_scheduler(ticked=homes)
    if runner._cron_thread is None or provider.name == runner._cron_provider.name:
        return
    runner._cron_ticker_stop.set()
    if not await _await_thread_exit(runner._cron_thread, timeout=5.0):
        raise RuntimeError("the built-in cron ticker did not stop")  # never two schedulers at once
    runner._cron_provider, runner._cron_ticker_stop = provider, threading.Event()
    runner._cron_thread = _start_cron_ticker(runner, provider, runner._cron_ticker_stop, homes)


async def _connect_relay(runner: Any) -> None:
    """Boot's relay steps (``run_startup``), which an unclaimed slot skipped for want of a login."""
    from gateway.relay import register_relay_adapter, self_provision_relay, send_relay_policy

    def _provision() -> None:
        self_provision_relay()
        if register_relay_adapter():
            send_relay_policy()

    await asyncio.to_thread(_provision)
    runner._on_relay_provisioned()
    await runner.reconcile_profile_platforms(None, reason="pool-claim")
    runner._start_relay_provision_retry()


async def apply_claim(runner: Any) -> dict[str, Any]:
    from gateway.run import _reload_runtime_env_preserving_config_authority
    from gateway.run_runtime_listener import _webapp_lifecycle_lock
    from gateway.webapp_listener import webapp_settings
    from hermes_cli.pool_claim import claim_marker
    from hermes_constants import get_process_hermes_home

    # The claim's env vars reached the dashboard's process, not this one: every step below reads them.
    await asyncio.to_thread(_reload_runtime_env_preserving_config_authority)
    async with _webapp_lifecycle_lock(runner):
        target_api = getattr(runner, "webapp_api", None) or getattr(runner, "session_api", None)
        app = getattr(target_api, "app", None)
        refresh = getattr(app, "refresh_public_url", None)
        if refresh is not None:
            public_url = (await asyncio.to_thread(webapp_settings, get_process_hermes_home())).public_url
            # Same guard as the canonical in-place reload (gateway/run_runtime_listener.py): an unset or
            # unchanged URL is not refreshed, and a failed refresh must not abort the claim here, after
            # the cron swap and before the marker and relay steps.
            if public_url and public_url != getattr(getattr(app, "state", None), "listener_public_url", None):
                try:
                    refresh(public_url)
                except Exception:
                    logger.warning(
                        "pool-claim public_url refresh failed; continuing with the current listener URL",
                        exc_info=True,
                    )
    await _swap_cron_scheduler(runner)
    # The scale-to-zero watcher is armed by _start_owner_watchers() itself when the slot is opted in
    # (gateway/run_startup.py); arming it again here would spawn a second, competing sleep watcher.
    runner._start_owner_watchers()
    claim_marker().touch(mode=0o600, exist_ok=False)
    # In the background: the claim's answer does not wait on the connector.
    runner._retain_background_task(asyncio.create_task(_connect_relay(runner), name="pool-claim-relay"))
    return {"applied": True}
