#!/usr/bin/env python3
"""Strict CI aggregate gate (shared by ci.yaml and the stable orchestrator).

Behavior tests: tests/ci/test_required_results.py

Input: the JSON ``toJSON(needs)`` of the all-checks-pass job on stdin.

The gate is fail-closed, because it is the only required check on ``main``:
whatever it does not notice, nothing else will.

* A job that failed, was cancelled, or reported any other non-success fails.
* A job that never reported at all fails, unless no lane selected it. A job the
  path filter never started cannot report, and reading that absence as a hole
  left the required check hanging on a pipeline that was in fact green. A job
  whose lane was selected and never reported still fails, by name.
* ``detect`` must report every lane this gate reads (``LANE_JOBS`` and
  ``REPO_GUARD_LANES``) as an explicit ``true`` or ``false``. A lane missing
  from its outputs resolves to ``''`` in every job's ``if``: the job skips,
  the gate sees a skip of an unselected lane, and the required check goes
  green over a pipeline that ran nothing. That is the failure this check
  exists for; an empty classification fails it by name.
* A job whose lanes are all off may skip: that is the path filter working,
  not a hole. In release mode a skip additionally fails unless the job is in
  :data:`EXCLUDED_JOBS` (the deferred Desktop E2E).
* A **draft** pull request may skip any lane job, whatever ``detect`` said:
  the test lanes carry ``github.event.pull_request.draft == false`` in their
  ``if:`` on purpose, so on a draft they skip while ``detect`` still reports
  the lane true. Reading that deliberate skip as a failure turned every draft
  PR red for a pipeline that had not been asked to run yet, and a false red
  that common is how a real one stops being visible. Draft is a pre-merge
  state: the required verdict comes from the run that ``ready_for_review``
  (or a later push) starts, which is why ``ci.yaml`` listens for that event.
  ``ALWAYS_JOBS`` still fail on a skip in draft mode, and so does a job whose
  result is failure, cancelled or timed_out: only a skip is tolerated, and
  only on a draft. A job that never reported at all still fails: a declared
  ``needs`` entry always reports something, so an absence there is a broken
  pipeline rather than a draft.

The PR-only checks are steps of ``repo-guards``, a job that runs on every
event, so none of them reaches the gate as a skip. The OSV scan runs weekly
and on pushes to ``main`` (``osv-scanner.yml``), never per PR, and is not part
of this gate.

``--allow-superseded`` (pull_request runs only, never release): GitHub can
deliver the same ``pull_request`` event twice for one push (seen when the push
also dismisses a stale review). Both runs share the per-PR concurrency group,
so the newer cancels the older. The older run's gate then fails on
``cancelled`` jobs, and branch protection requires the gate of *every* check
suite on the head SHA, so the PR stays blocked even after the surviving run
passes. With the flag, a gate whose only non-successes are ``cancelled`` jobs
asks the Actions API whether a run of the same workflow, event, head SHA, head
branch and head repository that started *later* (``run_started_at``, ties
broken by the higher run id) is still live or succeeded. If so, that run's own
gate carries the required verdict, and this one passes. Delegation only points
forward, so it is acyclic: the last run to start can never pass by delegation,
and two cancelled duplicates cannot vouch for each other. Only a run's first executed attempt may delegate: attempt 1, or
attempt 2 of a fork run whose attempt 1 only waited for approval. Any other
rerun, failure, missing job, API error or lack of such a run keeps the gate
failing.

``--inherited-baseline`` (pull_request runs only) scopes the verdict to what the
pull request itself broke. ``main`` has been red since 2026-12-20, so every PR
that touches Python - which is most of them - runs the whole six-shard suite and
goes red on failures it never touched; a required check that is red before the
PR exists stops carrying information. With the flag, a required job that failed
is excused when **every** check run it produced also fails in at least one of
the last three completed push or nightly runs of this workflow on ``main``: that
failure is inherited, not introduced. The window is three runs, not one, because
a single green snapshot of a flaky check (``tests/gateway/test_authority_stream``
on 2026-12-24) turned that flake into a red on every pull request. A job that adds any failing check run ``main`` does not have keeps
failing the gate, and the excused and newly-failing checks are named in the log,
so the verdict says which of the two it is instead of a bare red.

The scoping is deliberately narrow and fails closed:

* Pull requests only. Release runs are strict, and a push to ``main``, a
  dispatch and the nightly full run judge every lane they started - those are
  the runs that produce the baseline, so they can never be excused by it.
* The baseline is read from the Actions API, never from a file the PR could
  edit. An unreadable baseline, no completed run on ``main``, a failed job with
  no check run this map can attribute, a cancelled or never-reported job, and
  any classification error all keep the plain verdict.
* The granularity is the check run (one per shard, per OS, per workflow job),
  which is what GitHub itself gates on. A new failure inside a shard that is
  already red on ``main`` is invisible to it; the nightly full run on ``main``
  is the net that catches what that misses.

    echo "$NEEDS" | python3 scripts/ci/required_results.py [--release | --allow-superseded | --inherited-baseline]
"""

from __future__ import annotations

import argparse
import json
import os
import sys
import urllib.parse
import urllib.request
from typing import Any, Callable

# Deferred jobs excluded from strict release mode (none currently).
DEFERRED_JOBS: tuple[str, ...] = ()
EXCLUDED_JOBS = frozenset(DEFERRED_JOBS)

NEEDS_JSON_OUTPUT = "needs-json"

# Every job in the gate's ``needs`` and the lanes that select it, mirroring
# the ``if:`` on each job in ci.yaml. A job runs when any of its lanes is
# true. ``tests/ci/test_required_results.py`` reads ci.yaml and fails
# when a job in the gate's needs is missing from this map, so a lane added
# upstream cannot join the pipeline unnoticed.
LANE_JOBS: dict[str, tuple[str, ...]] = {
    "tests": ("python", "e2e", "e2e_upgrade"),
    # No lane: every job in tests-os.yml refuses a pull request, so ci.yaml
    # selects the call by event (release or dispatch) instead. A lane here
    # made the gate demand a skip it had itself made impossible.
    "tests-os": (),
    "lint": ("python", "frontend"),
    "js-tests": ("frontend",),
    "rust-tests": ("rust",),
    "remote-backends": ("remote_backends",),
    "catalog-tests": ("catalog",),
    "bootstrap-installer": ("bootstrap",),
    "e2e-desktop-core": ("e2e_desktop_core", "desktop_core_deflake"),
    "e2e-desktop-update": ("e2e_desktop_update",),
    "docs-site": ("site",),
}

# Jobs with no lane gate: they run on every event, so a skip, a failure or a
# missing result there is a broken pipeline rather than a path filter.
ALWAYS_JOBS: tuple[str, ...] = ("detect", "repo-guards")

# Lanes the gate reads only through repo-guards' step gates. The job runs on
# every event, but a lane that never reached it skips that check silently, so
# the classification must name them too.
REPO_GUARD_LANES: tuple[str, ...] = (
    "scan",
    "deps",
    "npm_lock",
    "uv_lock",
    "docker_meta",
)

# Every lane the gate reads. ``detect`` must report each one as true/false;
# anything else is a classification that never ran.
CONSUMED_LANES: tuple[str, ...] = tuple(
    sorted(
        {lane for lanes in LANE_JOBS.values() for lane in lanes} | set(REPO_GUARD_LANES)
    )
)

# The check-run name of each job in the gate's ``needs``, as GitHub reports it.
# A called workflow's jobs come back as ``<caller name> / <called name>``, so the
# caller's ``name:`` is the prefix that attributes a failing check run to the
# ``needs`` entry that produced it - which is what ``--inherited-baseline`` needs
# to tell a failure this run introduced from one it inherited from ``main``.
# ``tests/ci/test_required_results.py`` reads ci.yaml and fails when a job's
# ``name:`` drifts from this map: a stale prefix would quietly stop excusing
# inherited failures, and a wrong one could excuse a job's own failure.
JOB_CHECK_NAMES: dict[str, str] = {
    "detect": "Detect affected areas",
    "tests": "Python tests",
    "tests-os": "OS-specific tests",
    "lint": "Python lints",
    "js-tests": "JS & TS checks",
    "rust-tests": "Rust tests",
    "remote-backends": "Remote terminal backends",
    "catalog-tests": "Catalog tests",
    "bootstrap-installer": "Bootstrap installer",
    "e2e-desktop-core": "Desktop core E2E",
    "e2e-desktop-update": "Desktop update E2E",
    "docs-site": "Docs Site",
    "repo-guards": "Repository guards",
}

# Conclusions that mean the job ran and failed. ``cancelled``, ``skipped`` and a
# job that never reported are pipeline states, never evidence about the code, so
# the inherited baseline must not excuse them.
_FAILING_CONCLUSIONS = frozenset({"failure", "timed_out"})


def _lane_value(value: Any) -> bool | None:
    """A lane as ``detect`` writes it, or None when it never reported one."""
    if value is True or value == "true":
        return True
    if value is False or value == "false":
        return False
    return None


def evaluate_gate(
    needs: dict[str, dict[str, Any]] | None,
    release: bool = False,
    draft: bool = False,
) -> dict[str, Any]:
    """Verdict for a ``needs`` context; see the module docstring.

    Returns ``ok``, plus sorted ``failed`` (every job that failed or never
    reported), ``allowed_skips`` (jobs no lane selected) and ``lane_errors``
    (classification holes, which fail the gate on their own).
    """
    failed: list[str] = []
    allowed_skips: list[str] = []
    lane_errors: list[str] = []
    entries = needs or {}
    if not entries:
        return {
            "ok": False,
            "failed": ["<no-needs>"],
            "allowed_skips": [],
            "lane_errors": [],
        }

    lanes = (entries.get("detect") or {}).get("outputs") or {}
    if not lanes:
        lane_errors.append(
            "detect reported no lanes: every lane reads as false and the whole "
            "pipeline would skip"
        )
    else:
        for lane in CONSUMED_LANES:
            if _lane_value(lanes.get(lane)) is None:
                lane_errors.append(
                    f"detect did not report lane {lane} as true/false: the job it "
                    "selects would skip without a result"
                )

    selected = {
        job: any(_lane_value(lanes.get(lane)) is True for lane in keys)
        for job, keys in LANE_JOBS.items()
    }

    for job in (*ALWAYS_JOBS, *LANE_JOBS):
        if job not in entries:
            # A job no lane selected never starts, so it can never report: the
            # path filter working is not a hole. Once a lane selects it, an
            # absent result is a pipeline that never ran the job it promised.
            if (
                job in LANE_JOBS
                and not selected.get(job, False)
                and (not release or job in EXCLUDED_JOBS)
            ):
                allowed_skips.append(job)
                continue
            failed.append(job)
            continue
        result = (entries[job] or {}).get("result")
        if result == "success":
            continue
        if (
            result == "skipped"
            and job not in ALWAYS_JOBS
            and (draft or not selected.get(job, False))
            and (not release or job in EXCLUDED_JOBS)
        ):
            allowed_skips.append(job)
            continue
        failed.append(job)

    # A job this map does not know (a new one mid-rollout) keeps the plain
    # policy: success or an unselected skip passes, anything else fails.
    for name, info in entries.items():
        if name in LANE_JOBS or name in ALWAYS_JOBS:
            continue
        result = (info or {}).get("result")
        if result == "success":
            continue
        if result == "skipped" and (not release or name in EXCLUDED_JOBS):
            allowed_skips.append(name)
            continue
        failed.append(name)

    return {
        "ok": not failed and not lane_errors,
        "failed": sorted(failed),
        "allowed_skips": sorted(allowed_skips),
        "lane_errors": lane_errors,
    }


def failing_checks(jobs: list[dict[str, Any]] | None) -> set[str]:
    """Names of the check runs that failed or timed out in one run's job list."""
    return {
        str(job.get("name"))
        for job in jobs or ()
        if job.get("conclusion") in _FAILING_CONCLUSIONS
    }


def attributed_checks(job: str, jobs: list[dict[str, Any]] | None) -> list[str]:
    """The check runs one ``needs`` entry produced, called-workflow jobs included."""
    prefix = JOB_CHECK_NAMES.get(job)
    if not prefix:
        return []
    names = []
    for entry in jobs or ():
        name = str(entry.get("name"))
        if name == prefix or name.startswith(f"{prefix} / "):
            names.append(name)
    return names


def excuse_inherited_failures(
    needs: dict[str, dict[str, Any]] | None,
    verdict: dict[str, Any],
    current_jobs: list[dict[str, Any]] | None,
    baseline_jobs: list[dict[str, Any]] | None,
) -> tuple[dict[str, Any], dict[str, list[str]], list[str]]:
    """Excuse the failed jobs whose every failing check run also fails on ``main``.

    ``baseline_jobs`` is the job list of every run in the baseline window
    (``_BASELINE_WINDOW`` runs), concatenated: a check run is inherited when it
    failed in any of them. Returns the verdict in the same shape, the excused
    ``{job: [check names]}``, and the check names that fail here but not on the
    baseline. Anything the baseline cannot explain stays a failure: an
    unattributable job, a cancelled or never-reported one, and every
    classification error.
    """
    inherited = failing_checks(baseline_jobs)
    here = failing_checks(current_jobs)
    excused: dict[str, list[str]] = {}
    still_failed: list[str] = []
    introduced: list[str] = []
    for job in verdict.get("failed") or ():
        result = ((needs or {}).get(job) or {}).get("result")
        failing = sorted(
            name for name in attributed_checks(job, current_jobs) if name in here
        )
        if (
            result not in _FAILING_CONCLUSIONS
            or not failing
            or not set(failing) <= inherited
        ):
            still_failed.append(job)
            introduced += [name for name in failing if name not in inherited]
            continue
        excused[job] = failing
    scoped = {
        "ok": not still_failed and not verdict.get("lane_errors"),
        "failed": sorted(still_failed),
        "allowed_skips": verdict.get("allowed_skips") or [],
        "lane_errors": verdict.get("lane_errors") or [],
    }
    return scoped, excused, sorted(set(introduced))


_LIVE_STATUSES = frozenset({"queued", "in_progress", "waiting", "pending", "requested"})


def only_cancellations(
    needs: dict[str, dict[str, Any]] | None, verdict: dict[str, Any]
) -> bool:
    """True when the gate failed solely because jobs were ``cancelled``."""
    failed = verdict["failed"]
    entries = needs or {}
    return bool(failed) and all(
        name in entries and (entries[name] or {}).get("result") == "cancelled"
        for name in failed
    )


def _entry_order(run: dict[str, Any]) -> tuple[str, int] | None:
    """When the run's current attempt entered the concurrency group (ties: higher id)."""
    started, run_id = run.get("run_started_at"), run.get("id")
    return (
        (started, run_id)
        if isinstance(started, str) and isinstance(run_id, int)
        else None
    )


def _head_identity(run: dict[str, Any]) -> tuple[str, int] | None:
    """The pushed branch and repository; both duplicates of one push share them.

    ``pull_requests`` is empty on fork runs, so the PR itself cannot be
    matched; branch plus head repository rules out another PR on the same SHA
    unless it is the same branch opened against a second base.
    """
    branch, repo = run.get("head_branch"), run.get("head_repository")
    repo_id = repo.get("id") if isinstance(repo, dict) else None
    return (
        (branch, repo_id)
        if isinstance(branch, str) and isinstance(repo_id, int)
        else None
    )


def find_superseding_run(own: dict[str, Any], runs: list[dict[str, Any]]) -> int | None:
    """Id of a later live or successful run of ``own``'s workflow on its head SHA.

    Only a run whose current attempt started strictly later (``run_started_at``,
    ties broken by the higher id) qualifies: the later entrant is the one that
    cancels. An attempt's start never moves back, so delegation is acyclic and
    the last run to start never delegates. The twin must also share ``own``'s
    head branch and head repository.
    """
    own_order, own_head = _entry_order(own), _head_identity(own)
    if own_order is None or own_head is None:
        return None
    for run in runs:
        order = _entry_order(run)
        if order is None or order <= own_order:
            continue
        if any(
            run.get(key) != own.get(key) for key in ("workflow_id", "head_sha", "event")
        ):
            continue
        if _head_identity(run) != own_head:
            continue
        if run.get("status") in _LIVE_STATUSES or (
            run.get("status") == "completed" and run.get("conclusion") == "success"
        ):
            return order[1]
    return None


_RUNS_PER_PAGE = 100
_MAX_RUN_PAGES = 10
# One run's job list, paged: the biggest run here has ~30 jobs, and a cap keeps a
# pathological listing from holding the required check open.
_MAX_JOB_PAGES = 5


def _github_get(path: str) -> Any:
    api = os.environ.get("GITHUB_API_URL", "https://api.github.com").rstrip("/")
    request = urllib.request.Request(f"{api}/{path.lstrip('/')}")
    request.add_header("Accept", "application/vnd.github+json")
    token = os.environ.get("GH_TOKEN") or os.environ.get("GITHUB_TOKEN")
    if token:
        request.add_header("Authorization", "Bearer " + token)
    with urllib.request.urlopen(request, timeout=30) as response:
        return json.load(response)


def superseding_run_id(fetch: Callable[[str], Any] = _github_get) -> int | None:
    """Look up this run (GITHUB_REPOSITORY/GITHUB_RUN_ID) and its duplicates.

    Runs are filtered server-side to this head SHA and event and read page by
    page (at most ``_MAX_RUN_PAGES``) until a successor qualifies or they end.
    """
    repo = os.environ["GITHUB_REPOSITORY"]
    own = fetch(f"repos/{repo}/actions/runs/{int(os.environ['GITHUB_RUN_ID'])}")
    # Only the first attempt that ran may delegate: attempt 1, or attempt 2 when
    # attempt 1 only waited for a maintainer to approve a fork run.
    if own["run_attempt"] != 1 and not (
        own["run_attempt"] == 2
        and fetch(f"repos/{repo}/actions/runs/{own['id']}/attempts/1")["conclusion"]
        == "action_required"
    ):
        return None
    base = f"repos/{repo}/actions/workflows/{int(own['workflow_id'])}/runs"
    for page in range(1, _MAX_RUN_PAGES + 1):
        query = urllib.parse.urlencode(
            {
                "head_sha": own["head_sha"],
                "event": own["event"],
                "per_page": _RUNS_PER_PAGE,
                "page": page,
            }
        )
        runs = fetch(f"{base}?{query}").get("workflow_runs") or []
        found = find_superseding_run(own, runs)
        if found is not None:
            return found
        if len(runs) < _RUNS_PER_PAGE:
            break
    return None


def _run_jobs(fetch: Callable[[str], Any], run_id: int) -> list[dict[str, Any]]:
    """Every job of one run, read page by page (at most ``_MAX_JOB_PAGES``)."""
    repo = os.environ["GITHUB_REPOSITORY"]
    jobs: list[dict[str, Any]] = []
    for page in range(1, _MAX_JOB_PAGES + 1):
        query = urllib.parse.urlencode({"per_page": _RUNS_PER_PAGE, "page": page})
        batch = (
            fetch(f"repos/{repo}/actions/runs/{run_id}/jobs?{query}").get("jobs") or []
        )
        jobs += batch
        if len(batch) < _RUNS_PER_PAGE:
            break
    return jobs


# How many of main's newest completed runs to list when looking for the ones
# that count: a dispatch or a release run can sit in front of them.
_BASELINE_LISTING = 30
# How many of those runs make up the baseline window. One run is not enough: a
# flaky check that happened to pass in the newest run (test_authority_stream,
# 2026-12-24) then reads as "this PR broke it" on every pull request. A check
# counts as inherited when it failed in ANY of the window's runs, so a flake
# stops being a false positive while a check that never failed on main still
# blocks the PR.
_BASELINE_WINDOW = 3
# The events whose runs describe ``main``'s own state. A manual dispatch or a
# release run on ``main`` does not: a release forces lanes a pull request never
# runs, and a dispatch can be green in a lane the last push found red, which
# would drop every inherited excuse until the next push.
_BASELINE_EVENTS = ("push", "schedule")


def baseline_run_ids(fetch: Callable[[str], Any] = _github_get) -> list[int]:
    """The newest completed push or nightly runs of this workflow on ``main``.

    At most :data:`_BASELINE_WINDOW` of them, newest first, and only those two
    events: a cancelled run measured nothing about ``main``, so it does not use
    up a place in the window. This run's own workflow id comes from the API
    rather than a constant, so a renamed workflow file still compares like with
    like. An empty list means there is nothing to compare with, and the caller
    keeps the plain verdict.
    """
    repo = os.environ["GITHUB_REPOSITORY"]
    own = fetch(f"repos/{repo}/actions/runs/{int(os.environ['GITHUB_RUN_ID'])}")
    query = urllib.parse.urlencode(
        {"branch": "main", "status": "completed", "per_page": _BASELINE_LISTING}
    )
    runs = (
        fetch(
            f"repos/{repo}/actions/workflows/{int(own['workflow_id'])}/runs?{query}"
        ).get("workflow_runs")
        or []
    )
    window = [
        int(run["id"])
        for run in runs
        if run.get("event") in _BASELINE_EVENTS and run.get("conclusion") != "cancelled"
    ]
    return window[:_BASELINE_WINDOW]


def compact_results(needs: dict[str, dict[str, Any]] | None) -> dict[str, str]:
    """{job_name: result} for every entry, for the PR comment assembler."""
    return {
        name: (info or {}).get("result", "") for name, info in (needs or {}).items()
    }


def render_report(
    needs: dict[str, dict[str, Any]] | None, verdict: dict[str, Any]
) -> list[str]:
    """Per-job lines plus ::error:: annotations for the failed set."""
    lines: list[str] = []
    entries = needs or {}
    for name in sorted(entries):
        result = (entries[name] or {}).get("result", "unknown")
        icon = {"success": "✅", "skipped": "⏭️"}.get(result, "❌")
        lines.append(f"{icon} {name}: {result}")
    for error in verdict.get("lane_errors") or ():
        lines.append(f"::error::{error}")
    if verdict["failed"]:
        failed = verdict["failed"]
        lines.append(f"::error::{len(failed)} job(s) failed: {', '.join(failed)}")
    return lines


def main(
    argv: list[str] | None = None, fetch: Callable[[str], Any] = _github_get
) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--release",
        action="store_true",
        help="Strict mode: a skipped excluded job is the only tolerated skip.",
    )
    parser.add_argument(
        "--draft",
        action="store_true",
        help="Pull request is a draft: a skipped lane job is tolerated, a failed one is not.",
    )
    parser.add_argument(
        "--allow-superseded",
        action="store_true",
        help="Pass a gate failed only by cancelled jobs when a newer duplicate run of the same head SHA is live.",
    )
    parser.add_argument(
        "--inherited-baseline",
        action="store_true",
        help=(
            "Pull request only: a job whose every failing check run also fails on the "
            "newest completed run of this workflow on main does not block this run."
        ),
    )
    args = parser.parse_args(argv)
    if args.release and args.allow_superseded:
        parser.error("--allow-superseded never applies to release runs")
    if args.release and args.draft:
        parser.error("--draft never applies to release runs")
    if args.release and args.inherited_baseline:
        parser.error("--inherited-baseline never applies to release runs")

    needs = json.load(sys.stdin)
    verdict = evaluate_gate(needs, release=args.release, draft=args.draft)
    compact = compact_results(needs)

    output_file = os.environ.get("GITHUB_OUTPUT")
    if output_file:
        with open(output_file, "a", encoding="utf-8") as fh:
            fh.write(f"{NEEDS_JSON_OUTPUT}={json.dumps(compact)}\n")

    print(f"{NEEDS_JSON_OUTPUT}={json.dumps(compact)}")
    excused: dict[str, list[str]] = {}
    introduced: list[str] = []
    if args.inherited_baseline and not verdict["ok"] and not verdict["lane_errors"]:
        # Read the baseline only when the verdict is already a failure: a green
        # run needs no excuse, and an API blip must not cost a pass. A
        # classification error is never excused either, so detect failing keeps
        # the plain verdict without spending an API call on it.
        try:
            baselines = baseline_run_ids(fetch)
            if not baselines:
                print(
                    "No completed push or nightly run on main to compare against, "
                    "keeping the failure"
                )
            else:
                baseline_jobs: list[dict[str, Any]] = []
                for run_id in baselines:
                    baseline_jobs += _run_jobs(fetch, run_id)
                verdict, excused, introduced = excuse_inherited_failures(
                    needs,
                    verdict,
                    _run_jobs(fetch, int(os.environ["GITHUB_RUN_ID"])),
                    baseline_jobs,
                )
        except (
            OSError,
            ValueError,
            KeyError,
            TypeError,
            AttributeError,
        ) as exc:  # fail closed
            print(
                f"Inherited-failure baseline lookup failed, keeping the failure: {exc}"
            )
    duplicate = None
    if args.allow_superseded and only_cancellations(needs, verdict):
        try:
            duplicate = superseding_run_id(fetch)
        except (
            OSError,
            ValueError,
            KeyError,
            TypeError,
            AttributeError,
        ) as exc:  # fail closed
            print(f"Superseding-run lookup failed, keeping the failure: {exc}")
    for line in render_report(needs, verdict):
        if duplicate is None or not line.startswith("::error::"):
            print(line)
    if excused:
        named = "; ".join(
            f"{job} ({', '.join(checks)})" for job, checks in sorted(excused.items())
        )
        print(
            f"::notice::Inherited from main, not introduced by this pull request: {named}"
        )
    if introduced:
        print(f"::error::Failing here but not on main: {', '.join(introduced)}")
    if duplicate is not None:
        print(
            f"::notice::Cancelled duplicate run: run {duplicate} on the same head SHA "
            "carries the required verdict"
        )
        return 0
    if verdict["ok"]:
        if args.release:
            print("All checks passed")
        elif args.draft:
            print(
                "All checks passed (draft pull request: unrun lanes were skipped on purpose)"
            )
        elif excused:
            print("All checks passed (the only failures are inherited from main)")
        else:
            print("All checks passed (or were skipped)")
    return 0 if verdict["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())
