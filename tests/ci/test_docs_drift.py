"""Docs drift ratchet: every DEFAULT_CONFIG key, slash command and usage string is documented, or baselined.

The checker lives in scripts/ci/check_docs_drift.py; this test is how CI runs it (the Python lane
already carries the repo's dependencies). Only NEW gaps fail."""
from __future__ import annotations

import importlib.util
import json
import re
import shlex
import sys
from pathlib import Path

import pytest

from cron.jobs import parse_schedule
from hermes_cli.config_defaults import DEFAULT_CONFIG
from hermes_cli.main import _build_cli_parser

ROOT = Path(__file__).resolve().parents[2]
CONTENT = ROOT / "apps" / "docs" / "content"
SCRIPT = ROOT / "scripts" / "ci" / "check_docs_drift.py"


@pytest.fixture(scope="module")
def drift():
    spec = importlib.util.spec_from_file_location("check_docs_drift", SCRIPT)
    assert spec is not None and spec.loader is not None
    module = importlib.util.module_from_spec(spec)
    sys.modules["check_docs_drift"] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def gaps(drift):
    return drift.find_gaps()


def test_no_new_undocumented_config_keys_or_slash_commands(drift, gaps):
    new, _ = drift.compare(gaps, drift._load_baseline())
    assert not any(new.values()), drift.failure_message(new)
    # Documenting a baselined key never fails a PR (that would punish the fix); the script
    # prints a note and `--update` prunes the baseline whenever someone gets to it.


def test_detects_each_documentation_form(drift, monkeypatch):
    docs = (
        "Set `agent.max_turns` to cap a run.\n"
        "Every `auxiliary.<task>.timeout` is in seconds; `display.pet.*` tunes the pet.\n"
        "Per model: `providers.<id>.models.<model>.timeout_seconds`.\n"
        "```yaml\ncompression:\n  threshold: 0.5\n```\n"
        "This sentence has emphasis on *agent.* things.\n"
    )
    monkeypatch.setattr(drift, "_docs_text", lambda: docs)
    monkeypatch.setattr(drift, "config_leaves", lambda: [
        "agent.max_turns", "auxiliary.vision.timeout", "display.pet.size",
        "compression.threshold", "agent.secret_knob", "auxiliary.vision.api_key",
        "providers.nous.models.hermes.timeout_seconds"])
    monkeypatch.setattr(drift, "slash_commands", list)
    assert drift.find_gaps()["config"] == ["agent.secret_knob", "auxiliary.vision.api_key"]


def _defaults(mapping, prefix=""):
    # Some resource attribute names contain literal dots; flatten from the config side.
    for name, value in mapping.items():
        key = prefix + name
        if isinstance(value, dict) and value:
            yield from _defaults(value, key + ".")
        else:
            yield key, value


def test_advanced_settings_show_current_defaults():
    defaults = dict(_defaults(DEFAULT_CONFIG))
    for lang in ("en", "zh-Hans"):
        page = CONTENT / lang / "reference/advanced-settings.md"
        rows = [line for line in page.read_text(encoding="utf-8").splitlines() if line.startswith("| `")]
        assert rows, page
        for row in rows:
            key, literal = re.findall(r"`([^`]+)`", row)[:2]
            value = json.loads(literal)
            assert type(value) is type(defaults[key]) and value == defaults[key], (page, key, defaults[key])


def test_reference_lists_advertised_tool_actions():
    """Use the stock tool schemas, not the plugins installed on the developer's machine."""
    reference = (CONTENT / "en/reference/tools-reference.md").read_text(encoding="utf-8")
    rows = dict(re.findall(r"^\| `([a-z_]+)` \| (.*)$", reference, re.MULTILINE))
    for path in (ROOT / "tests/fixtures/prompt_surface/tools").glob("*.json"):
        schema = json.loads(path.read_text(encoding="utf-8"))
        actions = schema["parameters"].get("properties", {}).get("action", {}).get("enum", [])
        if actions:
            name = schema["name"]
            documented = re.findall(r"[`'\"]([a-z_]+)[`'\"]", rows[name])
            missing = set(actions).difference(documented)
            assert not missing, f"{name} actions missing from tools-reference.md: {sorted(missing)}"


def test_automation_cli_examples_parse_without_dispatch():
    parser, _ = _build_cli_parser()
    for lang in ("en", "zh-Hans"):
        for guide in ("user-guide/features/cron.md", "guides/pipe-script-output.md"):
            page = CONTENT / lang / guide
            text = page.read_text(encoding="utf-8").replace("\\\n", " ")
            examples = re.findall(r"^hermes ((?:cron|send) .+)$", text, re.MULTILINE)
            assert examples, page
            for line in examples:
                if "[..." in line:
                    continue  # Synopsis, not an invocation.
                try:
                    # Stop at a shell comment, not a channel like discord:#ops or a quoted prompt.
                    lexer = shlex.shlex(line, posix=True)
                    lexer.whitespace_split = True
                    lexer.commenters = ""
                    args = []
                    for token in lexer:
                        if token in {"#", "||"}:
                            break
                        args.append(token)
                    parsed = parser.parse_args(args)
                    if args[:2] == ["cron", "create"]:
                        parse_schedule(parsed.schedule)
                except (SystemExit, ValueError) as exc:
                    pytest.fail(f"{page}: invalid CLI example: hermes {line} ({exc})")


def _slash_args_for(drift, tmp_path, monkeypatch, body: str, hints: dict[str, str]) -> list[str]:
    """Run the checker against a one-page docs tree and a stub registry."""
    page = tmp_path / "slash-commands.md"
    page.write_text(body, encoding="utf-8")
    monkeypatch.setattr(drift, "SLASH_PAGE", page)
    monkeypatch.setattr(drift, "_arg_hints", lambda: hints)
    monkeypatch.setattr(drift, "slash_commands", list)
    monkeypatch.setattr(drift, "config_leaves", list)
    return drift.find_gaps()["slash_args"]


def test_detects_undocumented_command_usage(drift, tmp_path, monkeypatch):
    """A command named in the docs still hides its usage string."""
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/save` | Export the session |\n",
        {"save": "<json|md|html> [filename] [redact]"},
    ) == ["save"]


def test_union_requires_the_full_form_not_one_branch(drift, tmp_path, monkeypatch):
    """``/save <json>`` is not the ``<json|md|html> [filename] [redact]`` usage."""
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/save <json>` | Export the session |\n",
        {"save": "<json|md|html> [filename] [redact]"},
    ) == ["save"]
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/save <json> [filename] [redact]` | Export the session |\n",
        {"save": "<json|md|html> [filename] [redact]"},
    ) == []
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/save <json|md|html> [filename] [redact]` | Export the session |\n",
        {"save": "<json|md|html> [filename] [redact]"},
    ) == []


def test_subcommand_does_not_replace_the_prompt_form(drift, tmp_path, monkeypatch):
    """``/loop status`` must not document the ``/loop <prompt>`` usage."""
    loop = "[interval] <prompt> [--times N] [--forever] [--later] [--until <condition>] | status | pause | resume | stop"
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/loop status` | Show loop status |\n",
        {"loop": loop},
    ) == ["loop"]
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/loop <prompt>` | Run a prompt on a loop |\n",
        {"loop": loop},
    ) == []
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/loop [interval] <prompt> [--times N] [--forever] [--later] [--until <condition>]` | Run a prompt |\n",
        {"loop": loop},
    ) == []


def test_bracket_optional_matches_bare_and_label_still_differs(drift, tmp_path, monkeypatch):
    """``[x]`` and ``x`` are the same argument; ``[focus]`` is not ``[focus instructions]``."""
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/rollback [number]` | List checkpoints |\n",
        {"rollback": "[number] [--all]"},
    ) == []
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/rollback number` | List checkpoints |\n",
        {"rollback": "[number] [--all]"},
    ) == []
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/refine [focus]` | Review now |\n",
        {"refine": "[focus instructions]"},
    ) == ["refine"]


def test_backup_literal_subcommands_still_document(drift, tmp_path, monkeypatch):
    """The literal ``export``/``import`` forms keep /backup documented."""
    backup = ("[snapshot [list|create [label]|restore <id>|prune [N]] "
              "| export [profile] [-o out.tar.gz] "
              "| import <archive.tar.gz> [--name <name>]]")
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/backup export [profile] [-o out.tar.gz]` | Export an agent |\n"
        "| `/backup import <archive.tar.gz> [--name <name>]` | Import an agent |\n",
        {"backup": backup},
    ) == []
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/backup export [profile] [-o out.tar.gz]` | Export an agent |\n",
        {"backup": backup},
    ) == []


def test_alias_usage_does_not_false_gap(drift, tmp_path, monkeypatch):
    """``/queue`` is ``/q``; an alias-only row documents the command."""
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/q <prompt>` | Queue a prompt |\n",
        {"queue": "[<prompt>|list|edit N <prompt>|rm N|move A B|clear]"},
    ) == []


def test_slash_args_baseline_stale_and_update(drift, tmp_path, monkeypatch):
    """A baselined usage that becomes documented is stale; --update rewrites it."""
    page = tmp_path / "slash-commands.md"
    page.write_text("| `/save <json> [filename] [redact]` | Export the session |\n", encoding="utf-8")
    monkeypatch.setattr(drift, "SLASH_PAGE", page)
    monkeypatch.setattr(drift, "_arg_hints", lambda: {"save": "<json|md|html> [filename] [redact]"})
    monkeypatch.setattr(drift, "slash_commands", list)
    monkeypatch.setattr(drift, "config_leaves", list)
    gaps = drift.find_gaps()
    assert gaps["slash_args"] == []
    new, stale = drift.compare(gaps, {"config": [], "slash_commands": [], "slash_args": ["save"]})
    assert new["slash_args"] == []
    assert stale["slash_args"] == ["save"]

    baseline = tmp_path / "baseline.json"
    monkeypatch.setattr(drift, "BASELINE", baseline)
    assert drift.main(["--update"]) == 0
    assert json.loads(baseline.read_text(encoding="utf-8"))["slash_args"] == []


def test_generic_subcommand_hint(drift, tmp_path, monkeypatch):
    """A bare ``[subcommand]`` hint is covered by any usage line with an argument."""
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/cron list` | List scheduled jobs |\n",
        {"cron": "[subcommand]"},
    ) == []
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/cron` | Manage scheduled jobs |\n",
        {"cron": "[subcommand]"},
    ) == ["cron"]


def test_ignores_commands_without_args_hint(drift, tmp_path, monkeypatch):
    """A command with no args_hint must not produce a usage gap."""
    assert _slash_args_for(
        drift, tmp_path, monkeypatch,
        "| `/quit` | Quit |\n",
        {"quit": "", "save": "<json|md|html>"},
    ) == ["save"]


def test_usage_forms_keeps_nested_groups_together(drift):
    """Nested brackets/angles must not split a union into nonsense forms."""
    forms = drift._usage_forms(
        "[snapshot [list|create [label]|restore <id>|prune [N]] | export [profile] | import <archive>]"
    )
    assert "snapshot [list|create [label]|restore <id>|prune [N]]" in forms
    assert "export [profile]" in forms
    assert "import <archive>" in forms
