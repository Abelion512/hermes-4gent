"""A listener that closes puts the shared boundary state back the way it found it.

``GatewayDashboardMount._bind_overlay`` mirrors the listener's boundary policy (``auth_required``,
``trusted_public_hosts``, ``trusted_public_origins`` and ``listener_public_url``) onto the app state
that readers outside a listener context see: a startup probe, a health check, the dashboard's own
pre-listener look. Nothing restored those values when the listener went away, so the last listener to
close left its policy behind - a host it trusted stayed trusted, and a sign-in requirement it had
stayed on. That is the DNS-rebinding guard reading a dead listener's settings.
"""
import asyncio
import sys
import types

from gateway.run_api import GatewayDashboardMount

PUBLIC_HOST = "desk-7f3a.example.ts.net"
PUBLIC_ORIGIN = f"https://{PUBLIC_HOST}"


class _Host:
    """Stands in for ``GatewayAppHost`` so the mount binds without the dashboard stack."""

    def __init__(self, web):
        self._web = web

    async def ensure(self):
        return self._web

    async def close(self):
        return None


def _shared_state():
    """What the process sees outside any listener: loopback only, no public host trusted."""
    return types.SimpleNamespace(
        gateway_runner=None,
        auth_required=False,
        trusted_public_hosts=frozenset(),
        trusted_public_origins=frozenset(),
        bound_host="127.0.0.1",
        bound_port=7000,
        withhold_session_token=False,
        loopback_companion=None,
    )


def _web(shared):
    def compute_auth_gate_boundary(*args, **kwargs):
        return True, frozenset({PUBLIC_HOST}), frozenset({PUBLIC_ORIGIN})

    app = types.SimpleNamespace(state=shared, router=types.SimpleNamespace(lifespan_context=lambda app: None))
    return types.SimpleNamespace(
        app=app,
        compute_auth_gate_boundary=compute_auth_gate_boundary,
        _configure_auth_gate=lambda *args: None,
    )


def test_close_restores_the_shared_boundary_a_listener_replaced(monkeypatch):
    shared = _shared_state()
    web = _web(shared)
    # No webapp surface: this is the private listener the native desktop talks to.
    monkeypatch.setitem(sys.modules, "hermes_cli.web_server", web)
    listener_state = types.SimpleNamespace(
        bound_host="0.0.0.0",
        bound_port=8443,
        auth_required=False,
        trusted_public_hosts=frozenset(),
        trusted_public_origins=frozenset(),
        listener_public_url=f"https://{PUBLIC_HOST}",
    )
    mount = GatewayDashboardMount(types.SimpleNamespace(session_authority=object()), listener_state, app_host=_Host(web))

    async def scenario():
        await mount.ensure()
        # While the listener serves, the shared state carries its boundary.
        assert shared.auth_required is True
        assert shared.trusted_public_hosts == frozenset({PUBLIC_HOST})
        assert shared.listener_public_url == f"https://{PUBLIC_HOST}"
        await mount.close()

    asyncio.run(scenario())

    assert shared.auth_required is False
    assert shared.trusted_public_hosts == frozenset()
    assert shared.trusted_public_origins == frozenset()
    assert getattr(shared, "listener_public_url", None) is None
