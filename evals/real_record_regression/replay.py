"""Deterministic replay of a redacted postmortem case (MODELED, not product behavior).

Each case records the shape of a failure: a compact tool-call transcript and an
expected outcome. This module replays the transcript with an explicit, documented
policy so the case set can be gated without a model or a live provider:

* success advances the transcript;
* an error with a retry budget left is retried (the budget is per failing call
  signature, so a repeated identical call is a loop, not a new attempt);
* a fatal error class (auth, permission, quota) never retries;
* a timeout that is retried and then succeeds is "recovered_after_error"; a
  timeout that exhausts the budget is "timeout";
* otherwise the outcome is "failed_permanently" or "completed".

The policy is a harness choice, not Hermes behavior. Real provider semantics
need live runs and are out of scope here.
"""

from __future__ import annotations

from typing import Any, Iterable, Optional

FATAL_ERROR_CLASSES = frozenset({"authentication_error", "permission_denied", "quota_exceeded"})
TIMEOUT_ERROR_CLASSES = frozenset({"timeout", "deadline_exceeded"})
VALID_OUTCOMES = frozenset({"completed", "recovered_after_error", "failed_permanently", "timeout"})
VALID_FAILURE_CLASSES = frozenset({"tool_friction", "goal_loop", "delegation_timeout", "compaction", "other"})


def _signature(call: dict[str, Any]) -> tuple[str, str]:
    return (str(call.get("tool", "")), str(call.get("args_summary", "")))


def replay(case: dict[str, Any]) -> str:
    """Return the outcome the transcript produces under the documented policy."""
    retries_left = int(case.get("retry_budget", 0))
    retried: set[tuple[str, str]] = set()
    recovered = False
    outcome = "completed"

    for call in case.get("tool_calls_ringkas") or []:
        result_class = str(call.get("result_class", "success"))
        if result_class == "success":
            if recovered:
                outcome = "recovered_after_error"
            continue

        error_class = str(call.get("error_class", ""))
        signature = _signature(call)

        if result_class == "timeout" or error_class in TIMEOUT_ERROR_CLASSES:
            if signature in retried or retries_left <= 0:
                if signature in retried:
                    # A repeated identical timeout is the loop, not a new attempt;
                    # keep waiting for a later successful call.
                    continue
                outcome = "timeout"
                break
            retried.add(signature)
            retries_left -= 1
            recovered = True
            continue

        if error_class in FATAL_ERROR_CLASSES:
            outcome = "failed_permanently"
            break

        if signature in retried:
            continue
        if retries_left <= 0:
            outcome = "failed_permanently"
            break
        retried.add(signature)
        retries_left -= 1
        recovered = True

    return outcome


def validate_case(case: dict[str, Any]) -> Optional[str]:
    """Return a problem string when the case is unusable, else None."""
    if not isinstance(case, dict):
        return "case is not an object"
    if case.get("synthetic") is not True:
        return "case is not marked synthetic (real recordings must not enter the repo unchecked)"
    if not case.get("id"):
        return "missing id"
    if case.get("failure_class") not in VALID_FAILURE_CLASSES:
        return f"invalid failure_class: {case.get('failure_class')!r}"
    if case.get("expected_outcome") not in VALID_OUTCOMES:
        return f"invalid expected_outcome: {case.get('expected_outcome')!r}"
    calls = case.get("tool_calls_ringkas")
    if not isinstance(calls, list) or not calls:
        return "tool_calls_ringkas must be a non-empty list"
    for index, call in enumerate(calls):
        if not isinstance(call, dict) or "tool" not in call or "result_class" not in call:
            return f"tool_calls_ringkas[{index}] missing tool/result_class"
        if call["result_class"] not in {"success", "error", "timeout"}:
            return f"tool_calls_ringkas[{index}] invalid result_class: {call['result_class']!r}"
    return None


def evaluate_case(case: dict[str, Any]) -> dict[str, Any]:
    """Compare a case against the replay; never raises on bad data (status='invalid')."""
    problem = validate_case(case)
    if problem:
        return {"id": case.get("id") if isinstance(case, dict) else "?", "status": "invalid",
                "reason": problem, "failure_class": case.get("failure_class") if isinstance(case, dict) else None}
    actual = replay(case)
    return {
        "id": case["id"],
        "title": case.get("title", ""),
        "expected_outcome": case["expected_outcome"],
        "actual_outcome": actual,
        "status": "pass" if actual == case["expected_outcome"] else "fail",
        "failure_class": case["failure_class"],
        "retry_budget": case.get("retry_budget", 0),
    }