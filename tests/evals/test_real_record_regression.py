"""S08: the real-record regression set — 10 synthetic cases, replay and redaction.

Invariants: every case is synthetic (no real recordings in the repo), has a valid
failure_class and a non-empty transcript; the replay agrees with the declared
expected outcome; a deliberately wrong expectation is caught; and the redaction
gate rejects a fake provider key instead of letting it into the repo.
"""
from __future__ import annotations

import json
from pathlib import Path

import pytest

from evals.real_record_regression.replay import (
    VALID_FAILURE_CLASSES,
    evaluate_case,
    replay,
    validate_case,
)
from evals.real_record_regression.redact import find_secrets, redact_text

CASES_DIR = Path(__file__).resolve().parents[2] / "evals" / "real_record_regression" / "cases"


def _load_cases() -> list[dict]:
    return [json.loads(path.read_text(encoding="utf-8")) for path in sorted(CASES_DIR.glob("*.json"))]


def test_exactly_ten_synthetic_cases_with_valid_classes():
    cases = _load_cases()
    assert len(cases) == 10
    for case in cases:
        assert case["synthetic"] is True
        assert case["failure_class"] in VALID_FAILURE_CLASSES
        assert validate_case(case) is None, case["id"]


def test_every_case_replays_to_its_expected_outcome():
    for case in _load_cases():
        assert replay(case) == case["expected_outcome"], case["id"]


def test_deliberate_wrong_expectation_is_caught():
    case = _load_cases()[0]
    broken = dict(case, expected_outcome="failed_permanently")
    result = evaluate_case(broken)
    assert result["status"] == "fail"
    assert result["actual_outcome"] == case["expected_outcome"]
    assert result["failure_class"] == case["failure_class"]


def test_invalid_case_is_reported_not_silently_passed():
    case = _load_cases()[0]
    result = evaluate_case(dict(case, synthetic=False))
    assert result["status"] == "invalid"
    assert "synthetic" in result["reason"]


def test_runner_exits_nonzero_and_reports_the_failure(tmp_path: Path):
    from evals.real_record_regression.run import main

    cases = tmp_path / "cases"
    cases.mkdir()
    (cases / "ok.json").write_text(json.dumps(_load_cases()[0]), encoding="utf-8")
    (cases / "broken.json").write_text(
        json.dumps(dict(_load_cases()[1], expected_outcome="failed_permanently")), encoding="utf-8")

    report = tmp_path / "report.json"
    assert main(["--cases", str(cases), "--out", str(report)]) == 1
    payload = json.loads(report.read_text(encoding="utf-8"))
    assert payload["cases_total"] == 2
    assert payload["passed"] == 1
    assert payload["failed"] == 1
    broken_row = next(row for row in payload["cases"] if row["id"] == "rr-002")
    assert broken_row["status"] == "fail"
    assert broken_row["actual_outcome"] == "recovered_after_error"


def test_redaction_rejects_a_fake_provider_key(tmp_path: Path):
    leaky = tmp_path / "leaky.json"
    leaky.write_text('{"note": "sk-live-abcdefghijklmnopqrstuvwxyz0123456789"}', encoding="utf-8")

    assert "api_key" in find_secrets(leaky.read_text(encoding="utf-8"))
    redacted = redact_text(leaky.read_text(encoding="utf-8"))
    assert "sk-live-" not in redacted
    assert "[REDACTED:api_key]" in redacted


def test_redaction_catches_emails_home_paths_and_private_ips():
    text = "mail me at ops@example.com from /home/abelion/project or 10.0.4.7"
    redacted = redact_text(text)
    assert "example.com" not in redacted
    assert "/home/abelion" not in redacted
    assert "10.0.4.7" not in redacted


def test_redaction_check_passes_on_the_case_set(tmp_path: Path):
    # The shipped cases must be clean; the check runs over the real directory.
    from evals.real_record_regression.redact import check_paths

    assert check_paths([CASES_DIR]) == []