"""Put a started gateway listener into gated mode (sign-in required).

``app.state`` is a ``ListenerAwareState``: the listener-scoped keys (``auth_required`` among them)
live on the overlay a listener binds for its own requests, so a write to ``web_server.app.state``
made outside a listener context lands on the shared state and never reaches the socket handler,
which reads the overlay. A fixture that wants a gated listener therefore sets the overlay the
listener bound at start, and mirrors the value onto the shared state for readers outside any
listener context, exactly as ``gateway/run_api.py:_bind_overlay`` does.
"""
from __future__ import annotations

from typing import Any

from hermes_cli import web_server
from hermes_cli.web_server_surface import bind_listener_state, shared_state


def require_gated_mode(handle: Any) -> None:
    """Require auth on *handle*'s listener, then prove the upgrade gate will see it."""
    overlay = getattr(getattr(handle, "app", None), "overlay", None)
    if overlay is None:
        raise AssertionError("started gateway handle exposes no listener overlay")
    overlay.auth_required = True
    shared_state(web_server.app.state).auth_required = True
    # The upgrade gate reads the overlay the mount binds, never the shared state, and it reads it
    # through the ``ListenerAwareState`` proxy a request runs under. Assert through that same path:
    # reading ``overlay.auth_required`` back would only prove the line above ran, not that the gate
    # will see the value.
    with bind_listener_state(overlay):
        assert web_server.app.state.auth_required is True
