"""Binding the gateway listener must not import fastapi.

``gateway/run_api`` imports :class:`hermes_cli.web_server_surface.ListenerOverlay` while it binds,
so a module-level fastapi import in that module put the dashboard stack's first import on every
cold start and stalled the listener before it served anything.
"""

import os
import subprocess
import sys
import textwrap
import types
from pathlib import Path

import pytest

REPO = Path(__file__).resolve().parents[2]

_PROBE = textwrap.dedent("""
    import sys

    # A module the import system cannot satisfy: any `import fastapi` raises ImportError.
    sys.modules['fastapi'] = None
    sys.modules['fastapi.middleware'] = None

    from hermes_cli.web_server_surface import ListenerOverlay, policy, route_on

    assert 'fastapi' not in {name for name, module in sys.modules.items() if module is not None}
    print('OK')
""")


def test_the_surface_module_imports_without_fastapi():
    env = {k: v for k, v in os.environ.items() if k in {"PATH", "LANG", "TZ", "TMPDIR"}}
    env.update(PYTHONPATH=str(REPO), PYTHONUNBUFFERED="1")
    result = subprocess.run([sys.executable, "-c", _PROBE], cwd=str(REPO), env=env,
                            capture_output=True, text=True, timeout=120, check=False)
    assert result.returncode == 0, result.stdout + result.stderr
    assert "OK" in result.stdout


def test_route_dependency_still_refuses_a_field_the_surface_leaves_off():
    from fastapi import HTTPException

    from hermes_cli.web_server_surface import route_on

    state = types.SimpleNamespace(ui_surface="gateway")
    request = types.SimpleNamespace(app=types.SimpleNamespace(state=state))
    with pytest.raises(HTTPException) as refused:
        route_on("desktop_plugins")(request)
    assert refused.value.status_code == 404

    state.ui_surface = "webapp"
    assert route_on("desktop_plugins")(request) is None
