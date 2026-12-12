"""Interim assistant messages reach the interactive CLI when streaming is off (#147037).

The gateway and the API server already hand the model's mid-turn commentary to
``interim_assistant_callback``. The CLI wired only ``stream_delta_callback``, which is set
only while ``display.streaming`` is on, so with streaming off that commentary was dropped.
These tests pin the CLI wiring: the agent gets the callback, the callback prints
un-streamed commentary, and commentary the stream already showed is not printed twice.
"""

from tests.hermes_cli.test_cli_provider_resolution import _import_cli


class _DummyAgent:
    """Records the kwargs ``_init_agent`` hands the agent."""

    def __init__(self, *args, **kwargs):
        self.kwargs = kwargs


def _shell(monkeypatch, *, streaming, interim):
    cli = _import_cli()
    monkeypatch.setitem(
        cli.CLI_CONFIG,
        "display",
        {"streaming": streaming, "interim_assistant_messages": interim},
    )

    def _runtime_resolve(**kwargs):
        return {
            "provider": "openrouter",
            "api_mode": "chat_completions",
            "base_url": "https://openrouter.ai/api/v1",
            "api_key": "test-key",
            "source": "env/config",
        }

    monkeypatch.setattr("hermes_cli.runtime_provider.resolve_runtime_provider", _runtime_resolve)
    monkeypatch.setattr("hermes_cli.runtime_provider.format_runtime_provider_error", lambda exc: str(exc))
    monkeypatch.setattr("hermes_cli.gateway_agent.GatewayAgent", _DummyAgent)
    monkeypatch.setattr("hermes_cli.gateway_session_store.session_store", lambda: None)
    return cli, cli.HermesCLI(model="gpt-5", compact=True, max_turns=1)


def _capture_print(cli, monkeypatch):
    printed = []
    monkeypatch.setattr(cli, "_cprint", lambda text, *args, **kwargs: printed.append(text), raising=False)
    return printed


def test_the_agent_gets_the_callback_when_streaming_is_off(monkeypatch):
    """display.streaming off: the agent is handed the interim callback and it prints."""
    cli, shell = _shell(monkeypatch, streaming=False, interim=True)
    assert shell.streaming_enabled is False
    assert shell._interim_assistant_messages is True
    assert shell._init_agent() is True

    callback = shell.agent.kwargs["interim_assistant_callback"]
    assert callable(callback)

    printed = _capture_print(cli, monkeypatch)
    callback("reading the failing test first")
    assert len(printed) == 1
    assert "reading the failing test first" in printed[0]


def test_commentary_the_stream_already_showed_is_not_printed_twice(monkeypatch):
    """display.streaming on: the stream owns the text, so the interim callback stays quiet."""
    cli, shell = _shell(monkeypatch, streaming=True, interim=True)
    assert shell.streaming_enabled is True
    assert shell._init_agent() is True

    callback = shell.agent.kwargs["interim_assistant_callback"]
    assert callable(callback)

    printed = _capture_print(cli, monkeypatch)
    callback("already on screen", already_streamed=True)
    assert printed == []

    callback("only in the commentary channel", already_streamed=False)
    assert len(printed) == 1
    assert "only in the commentary channel" in printed[0]


def test_the_flag_off_means_no_callback(monkeypatch):
    """display.interim_assistant_messages off: the agent gets None, nothing is printed."""
    cli, shell = _shell(monkeypatch, streaming=False, interim=False)
    assert shell._interim_assistant_messages is False
    assert shell._init_agent() is True
    assert shell.agent.kwargs["interim_assistant_callback"] is None


def test_blank_commentary_prints_nothing(monkeypatch):
    """Whitespace-only commentary never reaches the screen."""
    cli, shell = _shell(monkeypatch, streaming=False, interim=True)
    assert shell._init_agent() is True
    callback = shell.agent.kwargs["interim_assistant_callback"]
    printed = _capture_print(cli, monkeypatch)
    callback("   ")
    assert printed == []
