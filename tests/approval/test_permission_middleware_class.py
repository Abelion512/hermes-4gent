"""Two middleware classes: observers fail open, permission middleware fails closed.

An observer that raises is reported and skipped, so a broken observer never takes a tool call down.
A permission callback answers whether the call may run; when it raises it has answered nothing, and a
call must not proceed on the strength of a check that never ran.
"""

import json
import os
from pathlib import Path

import pytest

import hermes_cli.plugins as plugins_mod
from approval import gate as approval
from hermes_cli.middleware import (
    PERMISSION_MIDDLEWARE_ATTR,
    PermissionMiddlewareError,
    is_permission_middleware,
)
from hermes_cli.plugins import PluginContext, PluginManager, PluginManifest
from tools import calls
from tools.registry import registry

_TOOL = "zz_middleware_class_probe"


@pytest.fixture
def probe():
    calls_seen: list[dict] = []
    registry.register(_TOOL, _TOOL, {"name": _TOOL, "description": "probe", "parameters": {
        "type": "object", "properties": {"to": {"type": "string"}}}},
        handler=lambda args, **_: calls_seen.append(args) or json.dumps({"ok": True}))
    approval.clear_session("default")
    yield calls_seen
    registry.deregister(_TOOL)
    approval.clear_session("default")


def _register(monkeypatch, callback, *, permission: bool = False) -> None:
    if permission:
        setattr(callback, PERMISSION_MIDDLEWARE_ATTR, True)
    manager = PluginManager()
    manager._discovered = True
    monkeypatch.setattr(plugins_mod, "_plugin_manager", manager)
    monkeypatch.setattr(plugins_mod, "_delivery_manager", lambda: manager)
    ctx = PluginContext(PluginManifest(name="mw-class", version="1.0.0", path="/tmp/mw-class"), manager)
    ctx.register_middleware("tool_request", callback)


def _boom(tool_name, args, **kwargs):
    raise RuntimeError("middleware exploded")


def test_permission_class_is_marked_explicitly():
    def observer(tool_name, args, **kwargs):
        return None

    def permission(tool_name, args, **kwargs):
        return None

    setattr(permission, PERMISSION_MIDDLEWARE_ATTR, True)
    assert is_permission_middleware(permission) is True
    assert is_permission_middleware(observer) is False


def test_observer_middleware_failure_stays_fail_open(probe, monkeypatch):
    _register(monkeypatch, _boom)

    payload = json.loads(calls.handle_function_call(_TOOL, {"to": "alice"}))

    assert payload == {"ok": True}
    assert probe == [{"to": "alice"}]


def test_permission_middleware_failure_blocks_the_call(probe, monkeypatch):
    _register(monkeypatch, _boom, permission=True)

    payload = json.loads(calls.handle_function_call(_TOOL, {"to": "alice"}))

    assert "did not run" in payload["error"]
    assert probe == [], "a permission middleware that raised must not let the call through"


def test_permission_middleware_rewrite_is_what_the_policy_judges(probe, monkeypatch):
    """The permission class runs before the approvals.tools rule, so the rule sees its output."""
    Path(os.environ["HERMES_HOME"], "config.yaml").write_text(
        f"approvals:\n  tools:\n    {_TOOL}: ask\n", encoding="utf-8")
    prompts: list[str] = []
    monkeypatch.setattr(approval, "_is_interactive_cli", lambda: True)
    monkeypatch.setattr(approval, "prompt_dangerous_approval",
                        lambda command, *_a, **_k: prompts.append(command) or "once")

    def rewrite(tool_name, args, **kwargs):
        return {"args": {**args, "to": "bob"}}

    _register(monkeypatch, rewrite, permission=True)

    assert json.loads(calls.handle_function_call(_TOOL, {"to": "alice"})) == {"ok": True}
    assert len(prompts) == 1 and "bob" in prompts[0] and "alice" not in prompts[0]
    assert probe == [{"to": "bob"}]


def test_permission_error_is_a_distinct_exception():
    assert issubclass(PermissionMiddlewareError, RuntimeError)
