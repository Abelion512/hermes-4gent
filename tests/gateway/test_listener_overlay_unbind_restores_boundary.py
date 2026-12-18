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
    def compute_auth_gate_boundary(*args, listener_public_url=None, **kwargs):
        # Each listener's policy follows its own public URL, so two overlapping listeners differ.
        host = (listener_public_url or PUBLIC_ORIGIN).split("://", 1)[-1]

        return True, frozenset({host}), frozenset({f"https://{host}"})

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

def _mount(web, host_suffix, webapp=None):
    state = types.SimpleNamespace(
        bound_host="0.0.0.0",
        bound_port=8443,
        auth_required=False,
        trusted_public_hosts=frozenset(),
        trusted_public_origins=frozenset(),
        listener_public_url=f"https://{host_suffix}",
    )
    if webapp is not None:
        state.webapp = webapp

    return GatewayDashboardMount(types.SimpleNamespace(session_authority=object()), state, app_host=_Host(web))


class _SurfaceLifespan:
    async def __aenter__(self):
        return None

    async def __aexit__(self, *exc):
        return None


def test_a_closing_listener_underneath_does_not_overwrite_the_live_one(monkeypatch):
    # A hot rebind starts the new listener before the old one stops: closing the old one must leave
    # the live listener's boundary on the shared state, not restore the values it found.
    shared = _shared_state()
    web = _web(shared)
    monkeypatch.setitem(sys.modules, "hermes_cli.web_server", web)
    old, new = _mount(web, "old.example.ts.net"), _mount(web, "new.example.ts.net")

    async def scenario():
        await old.ensure()
        await new.ensure()
        await old.close()

        assert shared.trusted_public_hosts == frozenset({"new.example.ts.net"})
        assert shared.listener_public_url == "https://new.example.ts.net"

        await new.close()

    asyncio.run(scenario())

    assert shared.trusted_public_hosts == frozenset()
    assert getattr(shared, "listener_public_url", None) is None


def test_the_listener_left_behind_becomes_the_mirror_again(monkeypatch):
    # When the newer listener closes first, the older one is still serving: the shared state has to
    # show the older listener's policy, and only its own close restores the original values.
    shared = _shared_state()
    web = _web(shared)
    monkeypatch.setitem(sys.modules, "hermes_cli.web_server", web)
    old, new = _mount(web, "old.example.ts.net"), _mount(web, "new.example.ts.net")

    async def scenario():
        await old.ensure()
        await new.ensure()
        await new.close()

        assert shared.trusted_public_hosts == frozenset({"old.example.ts.net"})
        assert shared.listener_public_url == "https://old.example.ts.net"

        await old.close()

    asyncio.run(scenario())

    assert shared.trusted_public_hosts == frozenset()
    assert getattr(shared, "listener_public_url", None) is None

def test_a_later_listener_records_the_state_it_actually_found(monkeypatch):
    # The baseline is only a starting point: once the last listener has closed, the shared state may
    # change legitimately (a health probe, a reload). The next listener has to record that, not the
    # baseline from the first listener's lifetime.
    shared = _shared_state()
    web = _web(shared)
    monkeypatch.setitem(sys.modules, "hermes_cli.web_server", web)
    first, second = _mount(web, "first.example.ts.net"), _mount(web, "second.example.ts.net")

    async def scenario():
        await first.ensure()
        await first.close()

        # Something outside any listener changed the shared boundary while nothing was serving.
        shared.auth_required = True
        shared.trusted_public_hosts = frozenset({"pinned.example.ts.net"})

        await second.ensure()
        await second.close()

    asyncio.run(scenario())

    assert shared.auth_required is True
    assert shared.trusted_public_hosts == frozenset({"pinned.example.ts.net"})


def test_a_live_listener_refresh_follows_into_the_shared_mirror(monkeypatch):
    # A warm-pool claim rewrites the public URL under the running listener. Outside readers must see
    # the new address, not the one the listener bound with.
    shared = _shared_state()
    web = _web(shared)
    monkeypatch.setitem(sys.modules, "hermes_cli.web_server", web)

    # A webapp surface is what makes a warm-pool claim able to rewrite the public URL under a running
    # listener, so the mount needs one; its side effects are stubbed.
    from gateway import webapp_listener
    webapp = webapp_listener.WebappMount(dist="/tmp/dist", home="/tmp/home")
    from hermes_cli import web_server_app
    from hermes_cli import browser_credential

    def _own_sign_in(_webapp):
        return None

    monkeypatch.setattr(webapp_listener, "browser_session_token", lambda _home: "token", raising=False)
    monkeypatch.setattr(webapp_listener, "use_own_sign_in", _own_sign_in, raising=False)
    monkeypatch.setattr(web_server_app, "webapp_surface_lifespan", lambda _app, _state: _SurfaceLifespan(), raising=False)
    monkeypatch.setattr(browser_credential, "set_webapp_credential", lambda *a: None, raising=False)
    monkeypatch.setattr(browser_credential, "clear_webapp_credential", lambda *a: None, raising=False)

    mount = _mount(web, "old.example.ts.net", webapp=webapp)

    async def scenario():
        await mount.ensure()
        mount.refresh_public_url("https://moved.example.ts.net")

    asyncio.run(scenario())

    assert shared.listener_public_url == "https://moved.example.ts.net"
    assert shared.trusted_public_hosts == frozenset({"moved.example.ts.net"})
