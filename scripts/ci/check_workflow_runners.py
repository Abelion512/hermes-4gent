#!/usr/bin/env python3
"""Fail when a workflow that runs on pull_request or push to main asks for a
Blacksmith-only Linux runner.

Blacksmith is not installed on this fork. A job that keeps a ``blacksmith-*``
Linux label never gets a runner, so it sits in ``queued`` forever and the check
set never finishes — that is exactly what happened to the pull request checks
before the labels were moved to GitHub-hosted ``ubuntu-24.04``.

Scope, deliberately:

* workflows with their own ``pull_request`` trigger, or a ``push`` trigger that
  can fire on ``main``;
* every workflow those call through ``uses: ./.github/workflows/<file>``, because
  a called job queues on its own ``runs-on`` just the same.

Out of scope on purpose: release and manual/schedule-only workflows, and the
Windows, macOS and ``-arm`` labels, which are still Blacksmith there. The check
only rejects Linux Ubuntu labels, so those keep working while a regression here
cannot come back.

Usage: ``python3 scripts/ci/check_workflow_runners.py [--root .]``
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

from ruamel.yaml import YAML

WORKFLOW_DIR = Path(".github") / "workflows"
CALL_PATTERN = re.compile(r"uses:\s*\./\.github/workflows/([A-Za-z0-9._-]+\.ya?ml)")
# A Blacksmith Linux label: blacksmith-<n>vcpu-ubuntu-<version>, but not the -arm variants.
LINUX_LABEL = re.compile(r"blacksmith-[0-9]+vcpu-ubuntu-[0-9]+(?!-arm)")
PUSH_BRANCHES_THAT_HIT_MAIN = ("main", "master", "**")


def load(path: Path):
    yaml = YAML(typ="safe")
    with path.open("r", encoding="utf-8") as handle:
        return yaml.load(handle)


def triggers(document: object) -> set[str]:
    """The workflow's ``on:`` keys, as strings."""
    if not isinstance(document, dict):
        return set()
    on = document.get("on", document.get(True))
    if isinstance(on, str):
        return {on}
    if isinstance(on, list):
        return {str(item) for item in on}
    if isinstance(on, dict):
        return {str(key) for key in on}
    return set()


def fires_on_main_push(document: object) -> bool:
    if not isinstance(document, dict):
        return False
    on = document.get("on", document.get(True))
    if not isinstance(on, dict) or "push" not in on:
        return False
    push = on["push"]
    if not isinstance(push, dict):
        return True  # `push:` with no filter fires on every branch, main included
    branches = push.get("branches", push.get("branches-ignore"))
    if branches is None:
        return True
    if isinstance(branches, str):
        branches = [branches]
    return any(str(pattern) in PUSH_BRANCHES_THAT_HIT_MAIN for pattern in branches)


def runner_labels(runs_on: object) -> list[str]:
    """Every label a ``runs-on:`` value can name, including expression strings."""
    if isinstance(runs_on, str):
        return [runs_on]
    if isinstance(runs_on, list):
        labels: list[str] = []
        for item in runs_on:
            labels.extend(runner_labels(item))
        return labels
    if isinstance(runs_on, dict):
        labels = []
        for key in ("labels", "group"):
            if key in runs_on:
                labels.extend(runner_labels(runs_on[key]))
        return labels
    return []


def job_labels(document: object) -> list[tuple[str, str]]:
    """``(job name, label)`` for every label in the workflow's jobs."""
    found: list[tuple[str, str]] = []
    jobs = document.get("jobs") if isinstance(document, dict) else None
    if not isinstance(jobs, dict):
        return found
    for name, job in jobs.items():
        if not isinstance(job, dict):
            continue
        for label in runner_labels(job.get("runs-on")):
            found.append((str(name), label))
    return found


def collect_workflows(root: Path) -> tuple[dict[str, object], dict[str, str]]:
    """Parse every workflow; return (documents by file name, raw text by file name)."""
    directory = root / WORKFLOW_DIR
    documents: dict[str, object] = {}
    texts: dict[str, str] = {}
    for path in sorted(directory.iterdir()):
        if path.suffix not in (".yml", ".yaml"):
            continue
        documents[path.name] = load(path)
        texts[path.name] = path.read_text(encoding="utf-8")
    return documents, texts


def scope(documents: dict[str, object], texts: dict[str, str]) -> list[str]:
    """Workflows that run on pull_request / push to main, plus everything they call."""
    selected = {
        name
        for name, document in documents.items()
        if "pull_request" in triggers(document) or fires_on_main_push(document)
    }
    pending = list(selected)
    while pending:
        name = pending.pop()
        for callee in CALL_PATTERN.findall(texts.get(name, "")):
            if callee in documents and callee not in selected:
                selected.add(callee)
                pending.append(callee)
    return sorted(selected)


def find_violations(documents: dict[str, object], names: list[str]) -> list[tuple[str, str, str]]:
    violations: list[tuple[str, str, str]] = []
    for name in names:
        for job, label in job_labels(documents[name]):
            match = LINUX_LABEL.search(label)
            if match:
                violations.append((name, job, match.group(0)))
    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default=".", help="repository root (default: .)")
    arguments = parser.parse_args(argv)
    root = Path(arguments.root).resolve()

    try:
        documents, texts = collect_workflows(root)
    except Exception as error:  # noqa: BLE001 - a broken workflow file is the finding
        print(f"::error file={WORKFLOW_DIR}::could not parse the workflows: {error}")
        return 1

    names = scope(documents, texts)
    violations = find_violations(documents, names)

    if not violations:
        print(
            f"OK: {len(names)} workflow(s) run on pull_request or push to main "
            f"(including workflow_call targets) and none asks for a Blacksmith Linux runner."
        )
        return 0

    for name, job, label in violations:
        path = WORKFLOW_DIR / name
        print(
            f"::error file={path}::job '{job}' in {path} asks for '{label}', which only exists on "
            f"Blacksmith (not installed on this fork). Use a GitHub-hosted label such as "
            f"'ubuntu-24.04'."
        )
    print(
        f"\n{len(violations)} Blacksmith Linux label(s) in {len({v[0] for v in violations})} "
        f"workflow(s) that run on pull_request or push to main. Those jobs will queue forever "
        f"with no runner."
    )
    return 1


if __name__ == "__main__":
    sys.exit(main())
