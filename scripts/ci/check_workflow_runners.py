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
  a called job queues on its own ``runs-on`` just the same;
* every workflow a ``workflow_run`` trigger starts after one of those, and after
  another workflow already in scope. A ``workflow_run`` workflow runs in this
  repository on its own ``runs-on`` exactly like the rest: three of them kept a
  ``blacksmith-2vcpu`` label and queued forever after every CI run, which the
  first version of this guard missed because it only read ``pull_request`` and
  ``push``. Workflows reached only from a release or a dispatch stay out of
  scope with the release lanes below.

It also fails when a Windows or macOS runner label sits in one of those
workflows without the repository switch ``NON_LINUX_OS_LANES``: those lanes are
off by default, and a job that starts one anyway (or loses its switch while the
labels are reconciled upstream) queues on a runner this fork does not have.

Linux ``-arm`` labels are deliberately allowed. linux-arm64 is the Termux /
hermes-mobile target and must keep running.

Out of scope on purpose: release and manual/schedule-only workflows, where both
kinds of label are expected to be present.

Usage: ``python3 scripts/ci/check_workflow_runners.py [--root .]``
"""

from __future__ import annotations

import argparse
import re
import sys
from pathlib import Path

from ruamel.yaml import YAML, YAMLError

WORKFLOW_DIR = Path(".github") / "workflows"
CALL_PATTERN = re.compile(r"uses:\s*\./\.github/workflows/([A-Za-z0-9._-]+\.ya?ml)")
# A Blacksmith Linux label: blacksmith-<n>vcpu-ubuntu-<version>, but not the -arm variants.
# (?![-\w]) so that the -arm variant of the same image cannot match by backtracking.
LINUX_LABEL = re.compile(r"blacksmith-[0-9]+vcpu-ubuntu-[0-9]+(?![\w-])")
# A Windows or macOS label, on any runner. Linux -arm labels do not match: they must keep
# working (linux-arm64 is the Termux / hermes-mobile target).
NON_LINUX_OS_LABEL = re.compile(r"windows|macos", re.IGNORECASE)
# The repository variable every Windows and macOS lane has to sit behind.
NON_LINUX_OS_SWITCH = "NON_LINUX_OS_LANES"
# Matrix keys whose value names a runner. A test name that happens to say "windows" is not
# a runner and must not be reported.
RUNNER_MATRIX_KEYS = ("runner", "runs-on", "os", "label", "image")
PUSH_BRANCHES_THAT_HIT_MAIN = ("main", "master", "**")


def load(path: Path):
    yaml = YAML(typ="safe")
    with path.open("r", encoding="utf-8-sig") as handle:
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
    if "branches" in push:
        branches = push["branches"]
        if isinstance(branches, str):
            branches = [branches]
        return any(str(pattern) in PUSH_BRANCHES_THAT_HIT_MAIN for pattern in (branches or []))
    if "branches-ignore" in push:
        # An ignore list is the other way round: `branches-ignore: [gh-pages]` still runs on main,
        # and `branches-ignore: [main]` never does. Reading it as a branch list inverted both.
        ignored = push["branches-ignore"]
        if isinstance(ignored, str):
            ignored = [ignored]
        return not any(str(pattern) in PUSH_BRANCHES_THAT_HIT_MAIN for pattern in (ignored or []))
    return True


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


def matrix_runner_labels(matrix: object) -> list[str]:
    """Runner labels named inside a ``strategy.matrix``."""
    labels: list[str] = []

    def walk(node: object) -> None:
        if isinstance(node, dict):
            for key, value in node.items():
                if str(key) in RUNNER_MATRIX_KEYS:
                    labels.extend(runner_labels(value))
                else:
                    walk(value)
        elif isinstance(node, list):
            for item in node:
                walk(item)

    walk(matrix)
    return labels


def job_labels(document: object) -> list[tuple[str, str]]:
    """``(job name, label)`` for every label in the workflow's jobs, matrix included."""
    found: list[tuple[str, str]] = []
    jobs = document.get("jobs") if isinstance(document, dict) else None
    if not isinstance(jobs, dict):
        return found
    for name, job in jobs.items():
        if not isinstance(job, dict):
            continue
        strategy = job.get("strategy")
        matrix = strategy.get("matrix") if isinstance(strategy, dict) else None
        for label in [*runner_labels(job.get("runs-on")), *matrix_runner_labels(matrix)]:
            found.append((str(name), label))
    return found


def job_is_behind_switch(document: object, job_name: str) -> bool:
    """Does this job's condition or matrix read the NON_LINUX_OS_LANES switch?"""
    jobs = document.get("jobs") if isinstance(document, dict) else None
    job = jobs.get(job_name) if isinstance(jobs, dict) else None
    if not isinstance(job, dict):
        return False
    condition = str(job.get("if", ""))
    strategy = str(job.get("strategy", ""))
    return NON_LINUX_OS_SWITCH in condition or NON_LINUX_OS_SWITCH in strategy


def workflow_run_watches(document: object) -> set[str]:
    """The workflow display names this workflow starts after (``on.workflow_run.workflows``)."""
    if not isinstance(document, dict):
        return set()
    on = document.get("on", document.get(True))
    if not isinstance(on, dict) or "workflow_run" not in on:
        return set()
    run = on["workflow_run"]
    if isinstance(run, list):
        return {str(item) for item in run}
    if not isinstance(run, dict):
        return set()
    watched = run.get("workflows", [])
    if isinstance(watched, str):
        watched = [watched]
    return {str(name) for name in (watched or [])}


def display_name(document: object) -> str | None:
    """A workflow's ``name:``, which is what a ``workflow_run`` filter names."""
    if isinstance(document, dict) and isinstance(document.get("name"), str):
        return document["name"]
    return None


def collect_workflows(root: Path) -> tuple[dict[str, object], dict[str, str]]:
    """Parse every workflow; return (documents by file name, raw text by file name)."""
    directory = root / WORKFLOW_DIR
    documents: dict[str, object] = {}
    texts: dict[str, str] = {}
    for path in sorted(directory.iterdir()):
        if path.suffix not in (".yml", ".yaml"):
            continue
        documents[path.name] = load(path)
        texts[path.name] = path.read_text(encoding="utf-8-sig")
    return documents, texts


def scope(documents: dict[str, object], texts: dict[str, str]) -> list[str]:
    """Workflows reachable from the pull_request / push-to-main lanes, by call or by ``workflow_run``.

    A called job and a ``workflow_run`` job both queue on their own ``runs-on`` in this
    repository, so both are the guard's business. The walk repeats until it adds nothing, which
    covers a ``workflow_run`` chain (CI starts the review comment, the review relay starts the
    trusted-tier check) as well as a called workflow that itself starts another one.
    """
    selected = {
        name
        for name, document in documents.items()
        if "pull_request" in triggers(document) or fires_on_main_push(document)
    }
    while True:
        added = False
        in_scope_names = {
            display_name(documents[name]) for name in selected if display_name(documents[name])
        }
        for name, document in documents.items():
            if name in selected:
                continue
            if workflow_run_watches(document) & in_scope_names:
                selected.add(name)
                added = True
        for name in sorted(selected):
            for callee in CALL_PATTERN.findall(texts.get(name, "")):
                if callee in documents and callee not in selected:
                    selected.add(callee)
                    added = True
        if not added:
            return sorted(selected)


def find_violations(
    documents: dict[str, object], names: list[str]
) -> list[tuple[str, str, str, str]]:
    """``(workflow, job, label, kind)`` for every label that must not be here."""
    violations: list[tuple[str, str, str, str]] = []
    for name in names:
        document = documents[name]
        for job, label in job_labels(document):
            match = LINUX_LABEL.search(label)
            if match:
                violations.append((name, job, match.group(0), "linux"))
                continue
            os_match = NON_LINUX_OS_LABEL.search(label)
            if os_match and not job_is_behind_switch(document, job):
                violations.append((name, job, os_match.group(0).lower(), "os"))
    return violations


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--root", default=".", help="repository root (default: .)")
    arguments = parser.parse_args(argv)
    root = Path(arguments.root).resolve()

    try:
        documents, texts = collect_workflows(root)
    except (OSError, YAMLError) as error:  # a broken or unreadable workflow file is the finding
        print(f"::error file={WORKFLOW_DIR}::could not parse the workflows: {error}")
        return 1

    names = scope(documents, texts)
    violations = find_violations(documents, names)

    if not violations:
        print(
            f"OK: {len(names)} workflow(s) run on pull_request, push to main, or after one of those "
            f"(including workflow_call targets); none asks for a Blacksmith Linux runner, and "
            f"every Windows/macOS lane sits behind {NON_LINUX_OS_SWITCH}."
        )
        return 0

    for name, job, label, kind in violations:
        path = WORKFLOW_DIR / name
        if kind == "linux":
            print(
                f"::error file={path}::job '{job}' in {path} asks for '{label}', which only exists "
                f"on Blacksmith (not installed on this fork). Use a GitHub-hosted label such as "
                f"'ubuntu-24.04'."
            )
        else:
            print(
                f"::error file={path}::job '{job}' in {path} runs on a Windows/macOS runner "
                f"('{label}') without the {NON_LINUX_OS_SWITCH} switch. Put the lane behind "
                f"`if: ${{{{ vars.{NON_LINUX_OS_SWITCH} == 'true' }}}}` (or behind it in the job's "
                f"matrix): this fork has no Windows or macOS runner, so the job would queue with "
                f"no runner, and the lane must stay off by default."
            )
    linux = [v for v in violations if v[3] == "linux"]
    os_lanes = [v for v in violations if v[3] == "os"]
    summary = []
    if linux:
        summary.append(
            f"{len(linux)} Blacksmith Linux label(s) in {len({v[0] for v in linux})} workflow(s) "
            f"that run on pull_request, push to main, or after one of those. Those jobs will queue forever with no runner."
        )
    if os_lanes:
        summary.append(
            f"{len(os_lanes)} Windows/macOS label(s) in {len({v[0] for v in os_lanes})} workflow(s) "
            f"that run on pull_request, push to main, or after one of those, without {NON_LINUX_OS_SWITCH}. Those lanes "
            f"must stay off by default."
        )
    print("\n" + "\n".join(summary))
    return 1


if __name__ == "__main__":
    sys.exit(main())
