"""Load, validate and grade declarative task specs (prompt optimization).

A spec is data: tasks, a train/held-out split, a fixed candidate list and a
budget. Nothing here imports the agent or calls a model.

Rules enforced by :func:`validate_spec` (mirrors ``schema.json``):

* ids are unique and every task belongs to exactly one split;
* both splits are non-empty and disjoint;
* an id never appears in the other split's prompts/fixtures;
* a held-out fixture is never identical to a train fixture (after whitespace
  normalization) — that is data leakage, not just a name clash;
* metrics are exact/contains/rubric and carry the fields they need;
* candidates are uniquely named, non-empty and within max_variants;
* every budget value is positive and every fixture path stays in the workspace.
"""

from __future__ import annotations

import json
import os
import re

SCHEMA_VERSION = 1
METRICS = ("exact", "contains", "rubric")
_ID_RE = re.compile(r"^[a-z0-9][a-z0-9_-]*$")

_TOP_KEYS = {
    "schema",
    "id",
    "tasks",
    "train_ids",
    "heldout_ids",
    "budget",
    "variants",
    "max_variants",
}
_TASK_KEYS = {
    "id",
    "prompt",
    "fixtures",
    "metric",
    "expected",
    "must_contain",
    "criteria",
}
_BUDGET_KEYS = {"max_turns", "max_tool_calls", "max_seconds"}
_VARIANT_KEYS = {"name", "instruction"}


class SpecError(ValueError):
    """A spec failed validation; :attr:`errors` holds every problem found."""


def load_spec(path):
    """Read a spec JSON document. Raises SpecError on unreadable/invalid JSON."""
    try:
        with open(path, encoding="utf-8-sig") as f:
            spec = json.load(f)
    except OSError as exc:
        raise SpecError(f"cannot read {path}: {exc}") from exc
    except ValueError as exc:
        raise SpecError(f"{path} is not valid JSON: {exc}") from exc
    if not isinstance(spec, dict):
        raise SpecError(f"{path}: top level must be a JSON object")
    return spec


def _is_int(value):
    return isinstance(value, int) and not isinstance(value, bool)


def _is_number(value):
    return isinstance(value, (int, float)) and not isinstance(value, bool)


def _norm(text):
    return " ".join((text or "").split())


def _escapes(rel):
    return os.path.isabs(rel) or ".." in rel.replace("\\", "/").split("/")


def validate_spec(spec):
    """Return a list of human-readable problems; empty means valid."""
    if not isinstance(spec, dict):
        return ["top level must be a JSON object"]

    problems = _validate_top_level(spec)
    tasks_by_id = _validate_tasks(spec, problems)
    problems.extend(_validate_splits(spec, tasks_by_id))
    problems.extend(
        _leakage_problems(tasks_by_id, spec.get("train_ids"), spec.get("heldout_ids"))
    )
    problems.extend(_validate_budget(spec))
    problems.extend(_validate_variants(spec))
    return problems


def _validate_top_level(spec):
    """Check the document envelope and unknown top-level keys."""
    problems = [
        f"unknown top-level key: {key}" for key in sorted(set(spec) - _TOP_KEYS)
    ]
    if not isinstance(spec.get("id"), str) or not spec["id"].strip():
        problems.append("id must be a non-empty string")
    if spec.get("schema") != SCHEMA_VERSION:
        problems.append(f"schema must be {SCHEMA_VERSION}")
    return problems


def _validate_tasks(spec, problems):
    """Validate every task, registering ids as they are seen."""
    tasks = spec.get("tasks")
    if not isinstance(tasks, list) or not tasks:
        problems.append("tasks must be a non-empty array")
        return {}
    tasks_by_id = {}
    for index, task in enumerate(tasks):
        _validate_task(index, task, tasks_by_id, problems)
    return tasks_by_id


def _validate_task(index, task, tasks_by_id, problems):
    """Validate one task; problems are appended in their original order."""
    where = f"tasks[{index}]"
    if not isinstance(task, dict):
        problems.append(f"{where} must be an object")
        return
    tid = task.get("id")
    where = f"task {tid!r}" if isinstance(tid, str) else where
    for key in sorted(set(task) - _TASK_KEYS):
        problems.append(f"{where}: unknown key {key!r}")
    for required in ("id", "prompt", "metric"):
        if not task.get(required):
            problems.append(f"{where}: missing required key {required!r}")
    if not isinstance(tid, str) or not _ID_RE.match(tid):
        problems.append(f"{where}: id {tid!r} must match {_ID_RE.pattern}")
    elif tid in tasks_by_id:
        problems.append(f"duplicate task id {tid!r}")
    else:
        tasks_by_id[tid] = task
    if not isinstance(task.get("prompt"), str) or not task["prompt"].strip():
        problems.append(f"{where}: prompt must be a non-empty string")

    _validate_metric(task, where, problems)
    _validate_fixtures(task, where, problems)


def _validate_metric(task, where, problems):
    """Check the metric and the fields its kind needs."""
    metric = task.get("metric")
    if metric not in METRICS:
        problems.append(f"{where}: metric must be one of {METRICS}")
        return
    if metric == "exact":
        if not isinstance(task.get("expected"), str):
            problems.append(f"{where}: metric 'exact' needs a string 'expected'")
        return
    if metric == "contains":
        must = task.get("must_contain")
        if (
            not isinstance(must, list)
            or not must
            or not all(isinstance(s, str) and s for s in must)
        ):
            problems.append(
                f"{where}: metric 'contains' needs a non-empty 'must_contain' array of strings"
            )
        return
    _validate_rubric(task, where, problems)


def _validate_rubric(task, where, problems):
    """Check rubric criteria and that their weights sum above zero."""
    criteria = task.get("criteria")
    if not isinstance(criteria, list) or not criteria:
        problems.append(f"{where}: metric 'rubric' needs a non-empty 'criteria' array")
        return
    total = 0.0
    for j, criterion in enumerate(criteria):
        if not isinstance(criterion, dict) or not isinstance(
            criterion.get("contains"), str
        ):
            problems.append(f"{where}: criteria[{j}] needs a string 'contains'")
            continue
        weight = criterion.get("weight", 1.0)
        if not _is_number(weight) or not 0 <= weight <= 1:
            problems.append(f"{where}: criteria[{j}].weight must be within [0, 1]")
        total += float(weight)
    if total <= 0:
        problems.append(f"{where}: rubric weights must sum to more than 0")


def _validate_fixtures(task, where, problems):
    """Check fixture paths stay inside the workspace and contents are strings."""
    fixtures = task.get("fixtures") or {}
    if not isinstance(fixtures, dict):
        problems.append(f"{where}: fixtures must be an object of path -> content")
        return
    for rel, content in fixtures.items():
        if not isinstance(rel, str) or not rel:
            problems.append(f"{where}: fixture paths must be non-empty strings")
        elif _escapes(rel):
            problems.append(f"{where}: fixture path escapes the workspace: {rel!r}")
        if not isinstance(content, str):
            problems.append(f"{where}: fixture {rel!r} must be a string")


def _validate_splits(spec, tasks_by_id):
    """Check both splits are non-empty, disjoint and covered by known tasks."""
    train = spec.get("train_ids")
    held = spec.get("heldout_ids")
    problems = []
    for name, split in (("train_ids", train), ("heldout_ids", held)):
        if not isinstance(split, list) or not split:
            problems.append(f"{name} must be a non-empty array of ids")
        elif not all(isinstance(x, str) and x for x in split):
            problems.append(f"{name} must contain only non-empty strings")

    if (
        isinstance(train, list)
        and isinstance(held, list)
        and all(isinstance(x, str) for x in train + held)
    ):
        overlap = sorted(set(train) & set(held))
        if overlap:
            problems.append("train_ids and heldout_ids overlap: " + ", ".join(overlap))
        known = set(tasks_by_id)
        unknown = sorted({x for x in train + held if x not in known})
        if unknown:
            problems.append("split ids not present in tasks: " + ", ".join(unknown))
        missing = sorted(known - set(train) - set(held))
        if missing:
            problems.append("tasks not listed in any split: " + ", ".join(missing))
    return problems


def _validate_budget(spec):
    """Check the budget object and that each of its values is positive."""
    budget = spec.get("budget")
    if not isinstance(budget, dict):
        return ["budget must be an object"]

    problems = []
    for key in sorted(_BUDGET_KEYS - set(budget)):
        problems.append(f"budget: missing key {key!r}")
    for key in sorted(set(budget) - _BUDGET_KEYS):
        problems.append(f"budget: unknown key {key!r}")
    turns, calls = budget.get("max_turns"), budget.get("max_tool_calls")
    if not _is_int(turns) or turns < 1:
        problems.append("budget.max_turns must be a positive integer")
    if not _is_int(calls) or calls < 1:
        problems.append("budget.max_tool_calls must be a positive integer")
    seconds = budget.get("max_seconds")
    if not _is_number(seconds) or seconds <= 0:
        problems.append("budget.max_seconds must be a positive number")
    return problems


def _validate_variants(spec):
    """Check candidates are uniquely named and do not leak held-out ids."""
    variants = spec.get("variants")
    problems = []
    if not isinstance(variants, list) or not variants:
        problems.append("variants must be a non-empty array")
        variants = []
    names = set()
    for index, variant in enumerate(variants):
        if not isinstance(variant, dict):
            problems.append(f"variants[{index}] must be an object")
            continue
        for key in sorted(set(variant) - _VARIANT_KEYS):
            problems.append(f"variants[{index}]: unknown key {key!r}")
        name = variant.get("name")
        if not isinstance(name, str) or not name:
            problems.append(f"variants[{index}]: name must be a non-empty string")
        elif name in names:
            problems.append(f"duplicate variant name {name!r}")
        else:
            names.add(name)
        if not isinstance(variant.get("instruction"), str):
            problems.append(f"variants[{index}]: instruction must be a string")

    held = spec.get("heldout_ids")
    if isinstance(held, list):
        for index, variant in enumerate(variants):
            instruction = (
                variant.get("instruction") if isinstance(variant, dict) else None
            )
            if isinstance(instruction, str):
                hits = [hid for hid in held if hid in instruction]
                if hits:
                    problems.append(
                        f"variants[{index}]: instruction contains held-out id(s): {', '.join(hits)}"
                    )

    max_variants = spec.get("max_variants", len(variants))
    if not _is_int(max_variants) or max_variants < 1:
        problems.append("max_variants must be a positive integer")
    elif len(variants) > max_variants:
        problems.append(f"{len(variants)} variants exceed max_variants={max_variants}")
    return problems


def _leakage_problems(tasks_by_id, train, held):
    """Held-out ids/content must not reach the train side."""
    problems = []
    if not isinstance(train, list) or not isinstance(held, list):
        return problems
    train_text = {}
    train_fixtures = {}
    for tid in train:
        task = tasks_by_id.get(tid)
        if task is None:
            continue
        fixtures = (
            task.get("fixtures") if isinstance(task.get("fixtures"), dict) else {}
        )
        fixtures = {k: v for k, v in fixtures.items() if isinstance(v, str)}
        if not isinstance(task.get("prompt"), str):
            continue
        parts = [task["prompt"], *fixtures.values()]
        train_text[tid] = _norm("\n".join(parts))
        for content in fixtures.values():
            train_fixtures.setdefault(_norm(content), tid)
    for hid in held:
        task = tasks_by_id.get(hid)
        if task is None:
            continue
        haystack = " ".join(train_text.values())
        if hid in haystack:
            problems.append(f"held-out id {hid!r} appears in a train prompt/fixture")
        fixtures = (
            task.get("fixtures") if isinstance(task.get("fixtures"), dict) else {}
        )
        for content in fixtures.values():
            if not isinstance(content, str):
                continue
            if _norm(content) in train_fixtures:
                problems.append(
                    f"held-out task {hid!r} reuses fixture content from train task {train_fixtures[_norm(content)]!r}"
                )
    return problems


def validate_or_raise(spec):
    """Validate, raising :class:`SpecError` with every problem collected."""
    problems = validate_spec(spec)
    if problems:
        raise SpecError(
            "invalid task spec:\n" + "\n".join(f"  - {p}" for p in problems)
        )
    return spec


def split_ids(spec):
    """Return (train_ids, heldout_ids) after validation."""
    validate_or_raise(spec)
    return list(spec["train_ids"]), list(spec["heldout_ids"])


def build_prompt(variant, task):
    """A candidate instruction precedes the task prompt (empty variant = baseline)."""
    instruction = (variant or {}).get("instruction") or ""
    prompt = task["prompt"]
    return f"{instruction}\n\n{prompt}" if instruction.strip() else prompt


def materialize_fixtures(task, workspace):
    """Write a task's fixtures into `workspace`; paths are relative and contained."""
    for rel, content in (task.get("fixtures") or {}).items():
        if _escapes(rel):
            raise SpecError(
                f"task {task['id']!r}: fixture path escapes the workspace: {rel!r}"
            )
        dest = os.path.join(workspace, rel)
        parent = os.path.dirname(dest)
        if parent:
            os.makedirs(parent, exist_ok=True)
        with open(dest, "w", encoding="utf-8") as f:
            f.write(content)


def grade_task(task, answer):
    """Score one answer 0..1 with the task's declarative metric.

    exact/contains are deterministic; rubric is weighted keyword coverage, not an
    LLM judge (no model here).
    """
    answer = answer or ""
    metric = task["metric"]
    if metric == "exact":
        expected = task.get("expected", "")
        if _norm(answer) == _norm(expected):
            return 1.0, []
        return 0.0, [f"answer {answer!r} != expected {expected!r}"]
    if metric == "contains":
        missing = [s for s in task["must_contain"] if _norm(s) not in _norm(answer)]
        if missing:
            return 0.0, [f"answer is missing {missing!r}"]
        return 1.0, []

    total = earned = 0.0
    notes = []
    for criterion in task["criteria"]:
        weight = float(criterion.get("weight", 1.0))
        total += weight
        if _norm(criterion["contains"]) in _norm(answer):
            earned += weight
        else:
            notes.append(f"missing {criterion['contains']!r}")
    return (min(1.0, earned / total) if total else 0.0), notes
