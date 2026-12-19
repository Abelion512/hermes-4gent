"""#157913: browser_exec's script is built only where someone is asked, and the harness is held to it."""

from approval import gate


def _a_gateway_turn_where_a_person_can_answer(monkeypatch, decision):
    """Put check_browser_exec_guard on its asking path, with *decision* standing in for the prompt."""
    monkeypatch.setattr(gate, "_yolo_active", lambda: False)
    monkeypatch.setattr(gate.approval_context, "_get_approval_mode", lambda: "ask")
    monkeypatch.setattr(gate, "_presence", lambda approval_callback=None: (None, False, True, False))
    monkeypatch.setattr(gate, "_api_turn_unwatched", lambda: False)
    monkeypatch.setattr(gate, "_stranded_api_child_denial", lambda: None)
    monkeypatch.setattr(gate, "_is_unattended_turn_approval_context", lambda: False)
    monkeypatch.setattr(gate, "_is_local_viewer_turn", lambda: False)
    monkeypatch.setattr(gate, "_human_decision", decision)


def test_a_session_grant_answers_before_the_workspace_is_read(monkeypatch):
    """A grant reviews nothing, so it must not read (or refuse on) the workspace files it never showed."""

    def script():
        raise AssertionError("the workspace was read under a grant")

    _a_gateway_turn_where_a_person_can_answer(
        monkeypatch, lambda *a, **kw: (_ for _ in ()).throw(AssertionError("asked under a grant")))
    monkeypatch.setattr(gate, "is_approved", lambda *a, **kw: True)

    assert gate.check_browser_exec_guard(script)["approved"] is True


def test_a_person_is_shown_the_script_the_harness_will_run(monkeypatch):
    seen = {}

    def decision(spec, *, description, pattern_key, **ask):
        seen["command"] = ask["command"]
        return {"approved": False, "message": "BLOCKED", "pattern_key": pattern_key, "description": description}

    _a_gateway_turn_where_a_person_can_answer(monkeypatch, decision)
    monkeypatch.setattr(gate, "is_approved", lambda *a, **kw: False)
    built = []

    def script():
        built.append(True)
        return "print(1)\nagent_helpers.py sha256:abc\n"

    result = gate.check_browser_exec_guard(script)

    assert result["approved"] is False
    assert built == [True]
    assert seen["command"].startswith("browser_exec <<'PY'\nprint(1)")
