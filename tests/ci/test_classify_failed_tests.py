"""Unit tests for scripts/ci/classify_failed_tests.py.

The script's whole value is the decision it prints, so the parser, the decision
table, the environment and checkout guards, the cache and the exit codes are
tested against the exact log shapes the real run produced (a parametrized ID
with spaces, one with `` - `` inside its brackets, an application log line that
starts with ERROR but is not a pytest result) and against the failures the
first review round pointed at.
"""

from __future__ import annotations

import importlib.util
import json
import pathlib
import subprocess

import pytest

REPO_ROOT = pathlib.Path(__file__).resolve().parents[2]
SCRIPT = REPO_ROOT / "scripts" / "ci" / "classify_failed_tests.py"


@pytest.fixture(scope="module")
def classifier():
    spec = importlib.util.spec_from_file_location("classify_failed_tests", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(module)
    return module


# Real lines from run 51462317487, with the runner's timestamp prefix and the
# "  ❑ " marker the log renderer puts in front of a failure line.
LOG = """\
2026-12-23T23:46:00.1494795Z   ❑ FAILED tests/hermes_cli/test_relaunch.py::TestRelaunch::test_calls_execvp - AssertionError: assert [('/usr/bin/h...ume', 'abc'])] == [('/usr/bin/h...ume', 'abc'])]
2026-12-23T23:46:00.1513337Z FAILED tests/approval/test_approval_git_global_options.py::test_a_repeated_git_word_does_not_rescan_the_rest[git push --c git ] - AssertionError: assert (2527.3 - 2525.2) < 2
2026-12-23T23:46:00.1513337Z FAILED tests/approval/test_hardline_cmdpos_backtracking.py::test_command_position_groups_finish_on_blank_line_runs[("\\\\n" * 20 + "a/" * 20) * 300] - subprocess.CalledProcessError
2026-12-23T23:46:00.1513337Z ERROR agent.chat_completion_helpers:chat_completion_helpers.py:3537 Streaming failed before delivery: Error code: 429
2026-12-23T23:46:00.1513337Z FAILED tests/gateway/test_authority_stream.py::test_authority_stream_has_one_order_and_rejects_retired_callbacks[blocked] - AssertionError:
========================= short test summary info ==========================
"""

EXPECTED_NODES = {
    "tests/hermes_cli/test_relaunch.py::TestRelaunch::test_calls_execvp",
    "tests/approval/test_approval_git_global_options.py::test_a_repeated_git_word_does_not_rescan_the_rest[git push --c git ]",
    'tests/approval/test_hardline_cmdpos_backtracking.py::test_command_position_groups_finish_on_blank_line_runs[("\\\\n" * 20 + "a/" * 20) * 300]',
    "tests/gateway/test_authority_stream.py::test_authority_stream_has_one_order_and_rejects_retired_callbacks[blocked]",
}


# ── the log parser ───────────────────────────────────────────────────────────


def test_parse_returns_exactly_the_failing_nodes(classifier):
    assert set(classifier.parse_failed_tests(LOG)) == EXPECTED_NODES


def test_parse_ignores_application_log_lines(classifier):
    assert not [
        node for node in classifier.parse_failed_tests(LOG) if node.startswith("agent.")
    ]


def test_parse_keeps_the_message_as_the_signature(classifier):
    found = classifier.parse_failed_tests(LOG)
    assert found["tests/hermes_cli/test_relaunch.py::TestRelaunch::test_calls_execvp"][
        "message"
    ].startswith("AssertionError")


def test_parse_survives_a_separator_inside_the_param(classifier):
    log = "FAILED tests/x/test_y.py::test_z[a - b - c] - AssertionError: nope\n"
    found = classifier.parse_failed_tests(log)
    assert found == {
        "tests/x/test_y.py::test_z[a - b - c]": {
            "kind": "FAILED",
            "message": "AssertionError: nope",
        }
    }


def test_parse_survives_a_bracket_inside_the_param(classifier):
    log = "FAILED tests/x/test_y.py::test_z[[1, 2]] - AssertionError: nope\n"
    found = classifier.parse_failed_tests(log)
    assert list(found) == ["tests/x/test_y.py::test_z[[1, 2]]"]


def test_parse_accepts_nodes_outside_tests_dir(classifier):
    log = "FAILED plugins/nebula/test_guard.py::test_mask - AssertionError: boom\n"
    assert list(classifier.parse_failed_tests(log)) == [
        "plugins/nebula/test_guard.py::test_mask"
    ]


def test_parse_drops_tokens_that_are_not_test_nodes(classifier):
    log = (
        "FAILED something without a node\nERROR agent.chat:helpers.py:1 stream failed\n"
    )
    assert classifier.parse_failed_tests(log) == {}


def test_parse_keeps_failed_over_a_later_error(classifier):
    log = (
        "2026-01-01T00:00:00.0000000Z FAILED tests/gateway/test_x.py::test_y - AssertionError: boom\n"
        "2026-01-01T00:00:00.0000000Z ERROR tests/gateway/test_x.py::test_y - teardown\n"
    )
    found = classifier.parse_failed_tests(log)
    assert found == {
        "tests/gateway/test_x.py::test_y": {
            "kind": "FAILED",
            "message": "AssertionError: boom",
        }
    }


# ── the decision table ───────────────────────────────────────────────────────


@pytest.mark.parametrize(
    ("fork_status", "upstream_status", "expected"),
    [
        ("fail", "fail", "inherited"),
        ("fail", "pass", "fork_caused"),
        ("fail", "missing", "fork_only"),
        ("pass", "fail", "not_reproduced"),
        ("pass", "pass", "not_reproduced"),
        ("missing", "fail", "unknown"),
        ("unknown", "pass", "unknown"),
        ("fail", "unknown", "unknown"),
    ],
)
def test_classify_decision_table(classifier, fork_status, upstream_status, expected):
    assert (
        classifier.classify({"status": fork_status}, {"status": upstream_status})
        == expected
    )


def test_summarise_counts_every_label(classifier):
    results = [
        {"classification": "inherited"},
        {"classification": "inherited"},
        {"classification": "fork_caused"},
        {"classification": "unknown"},
    ]
    counts = classifier.summarise(results)
    assert counts == {
        "inherited": 2,
        "fork_caused": 1,
        "not_reproduced": 0,
        "fork_only": 0,
        "unknown": 1,
    }


def test_render_table_shows_both_sides(classifier):
    table = classifier.render_table(
        [
            {
                "node": "tests/a.py::test_one",
                "fork": {"status": "fail"},
                "upstream": {"status": "pass"},
                "classification": "fork_caused",
            }
        ]
    )
    assert "tests/a.py::test_one" in table
    assert "fork_caused" in table
    assert "fail" in table and "pass" in table


# ── the child environment and interpreter ────────────────────────────────────


def test_test_env_strips_ambient_state_and_blanks_providers(
    classifier, monkeypatch, tmp_path
):
    for key, value in {
        "PYTHONPATH": "/fork/src",
        "PYTEST_ADDOPTS": "-x",
        "VIRTUAL_ENV": "/somewhere",
        "HERMES_HOME": str(tmp_path / "real-home"),
        "ANTHROPIC_API_KEY": "sk-live",
        "OPENAI_API_KEY": "sk-live",
    }.items():
        monkeypatch.setenv(key, value)
    env = classifier._test_env(str(tmp_path / "fresh-home"))
    assert "PYTHONPATH" not in env
    assert "PYTEST_ADDOPTS" not in env
    assert "VIRTUAL_ENV" not in env
    assert env["HERMES_HOME"] == str(tmp_path / "fresh-home")
    assert env["ANTHROPIC_API_KEY"] == ""
    assert env["OPENAI_API_KEY"] == ""
    assert env["TZ"] == "UTC"


def test_resolve_python_prefers_hermes_python(classifier, monkeypatch, tmp_path):
    interpreter = tmp_path / "python"
    interpreter.write_text("", encoding="utf-8")
    monkeypatch.setenv("HERMES_PYTHON", str(interpreter))
    assert classifier.resolve_python(str(tmp_path)) == str(interpreter)


def test_resolve_python_uses_the_tree_venv(classifier, monkeypatch, tmp_path):
    monkeypatch.delenv("HERMES_PYTHON", raising=False)
    venv = tmp_path / ".venv" / "bin"
    venv.mkdir(parents=True)
    (venv / "python").write_text("", encoding="utf-8")
    assert classifier.resolve_python(str(tmp_path)) == str(venv / "python")


def test_resolve_python_does_not_fall_back_silently(classifier, monkeypatch, tmp_path):
    monkeypatch.delenv("HERMES_PYTHON", raising=False)
    assert classifier.resolve_python(str(tmp_path)) is None


def test_run_node_reports_unknown_without_an_interpreter(
    classifier, monkeypatch, tmp_path
):
    monkeypatch.delenv("HERMES_PYTHON", raising=False)
    result = classifier.run_node(str(tmp_path), "tests/a.py::test_one", [], 5)
    assert result["status"] == "unknown"
    assert ".venv" in result["detail"]


def _fake_run(monkeypatch, classifier, returncode, stdout, calls):
    def fake(*args, **kwargs):
        calls.append((args, kwargs))
        return subprocess.CompletedProcess(args[0], returncode, stdout, "")

    monkeypatch.setattr(classifier.subprocess, "run", fake)


@pytest.fixture()
def prepared_tree(classifier, monkeypatch, tmp_path):
    venv = tmp_path / ".venv" / "bin"
    venv.mkdir(parents=True)
    (venv / "python").write_text("", encoding="utf-8")
    monkeypatch.delenv("HERMES_PYTHON", raising=False)
    return tmp_path


def test_run_node_maps_a_failed_line(classifier, monkeypatch, prepared_tree):
    calls: list = []
    _fake_run(
        monkeypatch,
        classifier,
        1,
        "FAILED tests/a.py::test_one - AssertionError: boom\n1 failed\n",
        calls,
    )
    result = classifier.run_node(
        str(prepared_tree), "tests/a.py::test_one", ["-m", "x"], 5
    )
    assert result["status"] == "fail"
    assert "AssertionError" in result["detail"]
    _, kwargs = calls[0]
    assert kwargs["stdin"] is subprocess.DEVNULL
    assert kwargs["start_new_session"] is True
    assert kwargs["encoding"] == "utf-8"


def test_run_node_maps_a_pass(classifier, monkeypatch, prepared_tree):
    _fake_run(monkeypatch, classifier, 0, "1 passed\n", [])
    assert (
        classifier.run_node(str(prepared_tree), "tests/a.py::test_one", [], 5)["status"]
        == "pass"
    )


def test_run_node_maps_a_missing_node(classifier, monkeypatch, prepared_tree):
    _fake_run(
        monkeypatch, classifier, 4, "ERROR: not found: tests/a.py::test_one\n", []
    )
    assert (
        classifier.run_node(str(prepared_tree), "tests/a.py::test_one", [], 5)["status"]
        == "missing"
    )


def test_run_node_forwards_the_pytest_args(classifier, monkeypatch, prepared_tree):
    calls: list = []
    _fake_run(monkeypatch, classifier, 0, "1 passed\n", calls)
    classifier.run_node(
        str(prepared_tree), "tests/a.py::test_one", ["-m", "not live"], 5
    )
    assert calls[0][0][0][1:] == [
        "-m",
        "pytest",
        "tests/a.py::test_one",
        "-m",
        "not live",
    ]


# ── the GitHub API guards ────────────────────────────────────────────────────


def test_ancestry_reads_the_compare_status(classifier, monkeypatch):
    monkeypatch.setattr(
        classifier, "_api", lambda path, token: {"status": "ahead", "behind_by": 0}
    )
    assert (
        classifier.ancestry("o/r", "a" * 40, "b" * 40, None) == "upstream-is-ancestor"
    )
    monkeypatch.setattr(
        classifier, "_api", lambda path, token: {"status": "diverged", "behind_by": 3}
    )
    assert classifier.ancestry("o/r", "a" * 40, "b" * 40, None) == "not-an-ancestor"
    monkeypatch.setattr(
        classifier, "_api", lambda path, token: {"status": "ahead", "behind_by": 0}
    )
    assert (
        classifier.ancestry("o/r", "a" * 40, "b" * 40, None) == "upstream-is-ancestor"
    )


def test_ancestry_is_unverified_without_network(classifier, monkeypatch):
    def boom(path, token):
        raise classifier.ApiError("offline")

    monkeypatch.setattr(classifier, "_api", boom)
    assert classifier.ancestry("o/r", "a" * 40, "b" * 40, None) == "unverified"


def test_api_errors_are_wrapped(classifier, monkeypatch):
    def boom(*args, **kwargs):
        raise OSError("network down")

    monkeypatch.setattr(classifier._OPENER, "open", boom)
    with pytest.raises(classifier.ApiError):
        classifier._api("/repos/o/r/actions/runs/1", None)


def test_redirect_drops_the_token_on_a_port_change(classifier):
    handler = classifier._SameOriginRedirect()
    assert handler._origin("https://api.github.com/x") != handler._origin(
        "https://api.github.com:8443/x"
    )
    assert handler._origin("https://api.github.com/x") != handler._origin(
        "http://api.github.com/x"
    )


# ── inputs, cache and exit codes ─────────────────────────────────────────────


def test_tests_file_skips_comments_even_when_indented(classifier, tmp_path):
    path = tmp_path / "failing.txt"
    path.write_text(
        "  # a note\ntests/a.py::test_one\n\ntests/a.py::test_one\n", encoding="utf-8"
    )
    tests = classifier.read_tests_file(str(path))
    assert list(tests) == ["tests/a.py::test_one"]


def test_tests_file_reads_a_bom(classifier, tmp_path):
    path = tmp_path / "failing.txt"
    path.write_bytes("\ufefftests/a.py::test_one\n".encode("utf-8"))
    assert list(classifier.read_tests_file(str(path))) == ["tests/a.py::test_one"]


def test_cache_round_trips_and_reads_a_bom(classifier, tmp_path):
    path = tmp_path / "cache.json"
    fingerprint = {"upstream_sha": "a" * 40, "pytest_args": ["-m", "x"]}
    classifier.save_cache(
        str(path),
        fingerprint,
        {"tests/a.py::test_one": {"classification": "inherited"}},
    )
    assert classifier.load_cache(str(path), fingerprint) == {
        "tests/a.py::test_one": {"classification": "inherited"}
    }
    path.write_bytes(b"\xef\xbb\xbf" + path.read_bytes())
    assert classifier.load_cache(str(path), fingerprint)


def test_cache_from_another_setup_is_ignored(classifier, tmp_path, capsys):
    path = tmp_path / "cache.json"
    classifier.save_cache(str(path), {"upstream_sha": "a" * 40}, {"tests/a.py::t": {}})
    assert classifier.load_cache(str(path), {"upstream_sha": "b" * 40}) == {}
    assert "different run" in capsys.readouterr().err


def test_malformed_cache_exits_2(classifier, monkeypatch, tmp_path):
    monkeypatch.setattr(classifier, "tree_head", lambda tree: None)
    monkeypatch.setattr(classifier, "ancestry", lambda *args: "unverified")
    cache = tmp_path / "cache.json"
    cache.write_text("{not json", encoding="utf-8")
    args = _offline_args(tmp_path, ["tests/a.py::test_one"])
    assert classifier.main([*args, "--allow-tree-mismatch", "--cache", str(cache)]) == 2


def _offline_args(tmp_path, tests, **overrides):
    tests_file = tmp_path / "failing.txt"
    tests_file.write_text("\n".join(tests) + "\n", encoding="utf-8")
    args = [
        "--tests-file",
        str(tests_file),
        "--upstream-sha",
        "b" * 40,
        "--head-sha",
        "a" * 40,
        "--fork-tree",
        str(tmp_path),
        "--upstream-tree",
        str(tmp_path),
    ]
    return args


def test_main_rejects_a_missing_upstream_tree(classifier, tmp_path):
    tests_file = tmp_path / "failing.txt"
    tests_file.write_text("tests/a.py::test_one\n", encoding="utf-8")
    exit_code = classifier.main(
        [
            "--tests-file",
            str(tests_file),
            "--upstream-sha",
            "0" * 40,
            "--fork-tree",
            str(tmp_path),
            "--upstream-tree",
            str(tmp_path / "does-not-exist"),
        ]
    )
    assert exit_code == 2


def test_main_rejects_an_empty_tests_file(classifier, tmp_path):
    tests_file = tmp_path / "failing.txt"
    tests_file.write_text("# nothing\n", encoding="utf-8")
    assert (
        classifier.main(
            [
                "--tests-file",
                str(tests_file),
                "--upstream-sha",
                "b" * 40,
                "--fork-tree",
                str(tmp_path),
                "--upstream-tree",
                str(tmp_path),
            ]
        )
        == 2
    )


def test_main_requires_a_token_for_a_run_id(classifier, monkeypatch, tmp_path):
    monkeypatch.delenv("GH_TOKEN", raising=False)
    monkeypatch.delenv("GITHUB_TOKEN", raising=False)
    assert (
        classifier.main(
            [
                "--run-id",
                "1",
                "--upstream-sha",
                "b" * 40,
                "--fork-tree",
                str(tmp_path),
                "--upstream-tree",
                str(tmp_path),
            ]
        )
        == 2
    )


def test_main_rejects_a_tree_at_the_wrong_sha(classifier, monkeypatch, tmp_path):
    monkeypatch.setattr(classifier, "tree_head", lambda tree: "c" * 40)
    monkeypatch.setattr(classifier, "ancestry", lambda *args: "upstream-is-ancestor")
    tests_file = tmp_path / "failing.txt"
    tests_file.write_text("tests/a.py::test_one\n", encoding="utf-8")
    exit_code = classifier.main(
        [
            "--tests-file",
            str(tests_file),
            "--upstream-sha",
            "b" * 40,
            "--fork-tree",
            str(tmp_path),
            "--upstream-tree",
            str(tmp_path),
        ]
    )
    assert exit_code == 2


def test_main_rejects_a_run_that_has_not_finished(classifier, monkeypatch, tmp_path):
    monkeypatch.setenv("GH_TOKEN", "x")
    monkeypatch.setattr(
        classifier,
        "run_details",
        lambda repo, run_id, token: {"status": "in_progress", "head_sha": "a" * 40},
    )
    assert (
        classifier.main(
            [
                "--run-id",
                "1",
                "--upstream-sha",
                "b" * 40,
                "--fork-tree",
                str(tmp_path),
                "--upstream-tree",
                str(tmp_path),
            ]
        )
        == 2
    )


def test_main_refuses_a_non_ancestor_upstream(classifier, monkeypatch, tmp_path):
    monkeypatch.setattr(classifier, "tree_head", lambda tree: None)
    monkeypatch.setattr(classifier, "ancestry", lambda *args: "not-an-ancestor")
    tests_file = tmp_path / "failing.txt"
    tests_file.write_text("tests/a.py::test_one\n", encoding="utf-8")
    exit_code = classifier.main(
        [
            "--tests-file",
            str(tests_file),
            "--upstream-sha",
            "b" * 40,
            "--head-sha",
            "a" * 40,
            "--fork-tree",
            str(tmp_path),
            "--upstream-tree",
            str(tmp_path),
            "--allow-tree-mismatch",
        ]
    )
    assert exit_code == 2


def test_main_json_resumes_from_the_cache(classifier, monkeypatch, tmp_path, capsys):
    monkeypatch.setattr(classifier, "tree_head", lambda tree: None)
    monkeypatch.setattr(classifier, "ancestry", lambda *args: "unverified")
    monkeypatch.setattr(
        classifier,
        "run_node",
        lambda tree, node, args, timeout: {
            "status": "fail",
            "detail": "",
            "python": "/x",
        },
    )
    cache = tmp_path / "cache.json"
    args = _offline_args(tmp_path, ["tests/a.py::test_one"])
    assert (
        classifier.main(
            [*args, "--allow-tree-mismatch", "--cache", str(cache), "--json"]
        )
        == 0
    )
    capsys.readouterr()
    calls: list[str] = []
    monkeypatch.setattr(
        classifier,
        "run_node",
        lambda tree, node, args, timeout: (
            calls.append(node) or {"status": "pass", "detail": "", "python": "/x"}
        ),
    )
    assert (
        classifier.main(
            [*args, "--allow-tree-mismatch", "--cache", str(cache), "--json"]
        )
        == 0
    )
    assert calls == []
    payload = json.loads(capsys.readouterr().out)
    assert payload["tests"][0]["classification"] == "inherited"


# ── drift guard ──────────────────────────────────────────────────────────────


def test_default_pytest_args_match_the_justfile(classifier):
    justfile = (REPO_ROOT / "justfile").read_text(encoding="utf-8-sig")
    expression = classifier.DEFAULT_PYTEST_ARGS[
        classifier.DEFAULT_PYTEST_ARGS.index("-m") + 1
    ]
    recipe = [
        line
        for line in justfile.splitlines()
        if line.strip().startswith("scripts/run_tests.sh -m")
    ]
    assert recipe, "the test-shards recipe changed shape"
    assert any(expression in line for line in recipe), (
        "DEFAULT_PYTEST_ARGS drifted from the justfile's test-shards deselection"
    )
