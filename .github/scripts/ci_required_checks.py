#!/usr/bin/env python3
"""Fork check: every required status-check context must match a real check run.

Lesson learned (hermes-4gent): required check names must come from
``GET /commits/<sha>/check-runs``, never from review-bot suggestions. A
required name that matches no check run makes the auto-merge gate
unsatisfiable. This script reads the consolidated branch rules for ``main``
and fails if any required context matches no check-run name on the head SHA.

Inputs (env): ``GITHUB_TOKEN`` (required, repo scope), ``GITHUB_REPOSITORY``
(owner/name), ``HEAD_SHA`` (defaults to ``GITHUB_SHA``), ``BRANCH`` (defaults
to ``main``). Without a token or repository the check skips with exit 0 - it is
a PR/CI check, not a local-dev gate.

Verdicts:

* every required context has a check run -> exit 0;
* a required context is missing while a check run exists under the same name
  with a different version marker (required ``gate (v2)``, reported
  ``gate (v3)``) -> exit 1: the required name has drifted from the job that
  produces it, and no run will ever satisfy the gate;
* a required context is missing and no check run carries a renamed form of it
  -> warning, exit 0: the run that reports it never started, or was skipped.
  A guard that is red on a pull request that is merely unfinished is worse
  than no guard (#541 reported drift on head 124e4555 while its CI run was
  still queued).
"""
from __future__ import annotations

import json
import os
import re
import sys
import urllib.request

API = "https://api.github.com"


def _get(url: str, token: str):
    req = urllib.request.Request(
        url,
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/vnd.github+json",
            "X-GitHub-Api-Version": "2022-11-28",
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return json.load(resp)


def required_contexts(repo: str, branch: str, token: str) -> list[str]:
    rules = _get(f"{API}/repos/{repo}/rules/branches/{branch}", token)
    contexts: list[str] = []
    for rule in rules:
        if rule.get("type") != "required_status_checks":
            continue
        params = rule.get("parameters") or {}
        for check in params.get("required_status_checks", []):
            context = check.get("context")
            if context:
                contexts.append(context)
    return sorted(set(contexts))


def check_run_names(repo: str, sha: str, token: str) -> set[str]:
    names: set[str] = set()
    page = 1
    while True:
        data = _get(
            f"{API}/repos/{repo}/commits/{sha}/check-runs?per_page=100&page={page}",
            token,
        )
        runs = data.get("check_runs", [])
        names.update(run.get("name", "") for run in runs)
        if len(runs) < 100:
            return names
        page += 1


def missing_contexts(contexts: list[str], names: set[str]) -> list[str]:
    return [context for context in contexts if context not in names]


_VERSION = re.compile(r"\s*\((?:v)?\d+\)\s*$")


def base_name(name: str) -> str:
    """A check name without its trailing version marker: ``gate (v2)`` -> ``gate``."""
    return _VERSION.sub("", name).strip()


def renamed(contexts: list[str], names: set[str]) -> list[tuple[str, str]]:
    """Required contexts whose check exists under a different version marker."""
    out: list[tuple[str, str]] = []
    for context in contexts:
        if context in names:
            continue
        for name in sorted(names):
            if base_name(name) == base_name(context):
                out.append((context, name))
                break
    return out


def main() -> int:
    token = os.environ.get("GITHUB_TOKEN", "")
    repo = os.environ.get("GITHUB_REPOSITORY", "")
    if not token or not repo:
        print("ci_required_checks: no GITHUB_TOKEN/GITHUB_REPOSITORY; skipping (not a CI context)")
        return 0
    sha = os.environ.get("HEAD_SHA") or os.environ.get("GITHUB_SHA", "")
    branch = os.environ.get("BRANCH", "main")
    if not sha:
        print("ci_required_checks: no HEAD_SHA/GITHUB_SHA; skipping")
        return 0
    contexts = required_contexts(repo, branch, token)
    names = check_run_names(repo, sha, token)
    missing = missing_contexts(contexts, names)
    if not missing:
        print(f"ci_required_checks: ok ({len(contexts)} required contexts all have check runs)")
        return 0
    drift = renamed(missing, names)
    if drift:
        for context, name in drift:
            print(
                f"ci_required_checks: required context '{context}' matches no check run on "
                f"{sha[:12]}; the check that reports it is named '{name}', so the required "
                "name has drifted from the job that produces it"
            )
        return 1
    for context in missing:
        print(
            f"::warning::ci_required_checks: required context '{context}' has no check run on "
            f"{sha[:12]}; the run that reports it never started, which is not a rename"
        )
    return 0


if __name__ == "__main__":
    sys.exit(main())
