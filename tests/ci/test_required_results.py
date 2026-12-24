"""Behavior tests for the strict CI aggregate gate (scripts/ci/required_results.py)."""

import importlib.util
import json
import os
import re
import shutil
import subprocess
import sys
import urllib.parse
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[2] / "scripts" / "ci" / "required_results.py"

_spec = importlib.util.spec_from_file_location("required_results", SCRIPT)
required_results = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(required_results)

evaluate_gate = required_results.evaluate_gate
LANE_JOBS = required_results.LANE_JOBS
ALWAYS_JOBS = required_results.ALWAYS_JOBS
ALL_JOBS = (*ALWAYS_JOBS, *LANE_JOBS)
# Jobs a lane can select. ``tests-os`` has none: every job in its workflow
# refuses a pull request, so ci.yaml selects the call by event instead.
LANED_JOBS = sorted(job for job, lanes in LANE_JOBS.items() if lanes)


def green_needs(**overrides):
    """A complete green run: every lane reported off, every job succeeded."""
    needs = {"detect": {"result": "success",
                        "outputs": {lane: "false" for lane in required_results.CONSUMED_LANES}}}
    for job in ALL_JOBS:
        if job != "detect":
            needs[job] = {"result": "success"}
    needs.update(overrides)
    return needs


def lanes(**on):
    """detect outputs with every consumed lane off except the ones named."""
    return {"result": "success",
            "outputs": {lane: ("true" if lane in on else "false")
                        for lane in required_results.CONSUMED_LANES}}


def failed_jobs(output):
    """The job names in the gate's ``::error::N job(s) failed: ...`` line."""
    match = re.search(r"::error::\d+ job\(s\) failed: (.+)", output)
    return match.group(1).split(", ") if match else []


def test_a_green_run_passes():
    verdict = evaluate_gate(green_needs())
    assert verdict == {"ok": True, "failed": [], "allowed_skips": [], "lane_errors": []}


@pytest.mark.parametrize("job", sorted(LANE_JOBS))
@pytest.mark.parametrize("result", ["failure", "cancelled", "action_required", "unknown", None])
def test_any_non_success_result_fails(job, result):
    verdict = evaluate_gate(green_needs(**{job: {} if result is None else {"result": result}}))
    assert verdict["ok"] is False
    assert verdict["failed"] == [job]
    assert verdict["lane_errors"] == []


@pytest.mark.parametrize("job", LANED_JOBS)
@pytest.mark.parametrize("release", [False, True])
def test_a_selected_job_must_succeed(job, release):
    """A lane the classifier turned on must produce a result: a skip is not a pass."""
    lane = LANE_JOBS[job][0]
    needs = green_needs(detect=lanes(**{lane: True}))
    needs[job] = {"result": "skipped"}
    verdict = evaluate_gate(needs, release=release)
    assert verdict["ok"] is False
    assert verdict["failed"] == [job]
    assert verdict["allowed_skips"] == []


@pytest.mark.parametrize("job", LANED_JOBS)
@pytest.mark.parametrize("release", [False, True])
def test_a_selected_job_that_never_reported_fails(job, release):
    lane = LANE_JOBS[job][0]
    needs = green_needs(detect=lanes(**{lane: True}))
    del needs[job]
    verdict = evaluate_gate(needs, release=release)
    assert verdict["ok"] is False
    assert verdict["failed"] == [job]


@pytest.mark.parametrize("job", sorted(LANE_JOBS))
def test_an_unselected_skip_is_allowed(job):
    verdict = evaluate_gate(green_needs(**{job: {"result": "skipped"}}))
    assert verdict == {"ok": True, "failed": [], "allowed_skips": [job], "lane_errors": []}


@pytest.mark.parametrize("job", sorted(LANE_JOBS))
def test_an_unselected_skip_fails_in_release_mode(job):
    verdict = evaluate_gate(green_needs(**{job: {"result": "skipped"}}), release=True)
    assert verdict["ok"] is False
    assert verdict["failed"] == [job]


@pytest.mark.parametrize("job", ALWAYS_JOBS)
@pytest.mark.parametrize("release", [False, True])
def test_an_always_job_may_never_skip(job, release):
    verdict = evaluate_gate(green_needs(**{job: {"result": "skipped"}}), release=release)
    assert verdict["ok"] is False
    assert verdict["failed"] == [job]


@pytest.mark.parametrize("job", ALWAYS_JOBS)
def test_an_always_job_that_never_reported_fails(job):
    needs = green_needs()
    del needs[job]
    verdict = evaluate_gate(needs)
    assert verdict["ok"] is False
    assert verdict["failed"] == [job]


@pytest.mark.parametrize("job", sorted(LANE_JOBS))
def test_an_unselected_job_that_never_reported_is_allowed(job):
    """The path filter never started it, so it can never report: the gate stays green."""
    needs = green_needs()
    del needs[job]
    verdict = evaluate_gate(needs)
    assert verdict == {"ok": True, "failed": [], "allowed_skips": [job], "lane_errors": []}


@pytest.mark.parametrize("job", sorted(LANE_JOBS))
def test_an_unselected_job_that_never_reported_fails_in_release_mode(job):
    needs = green_needs()
    del needs[job]
    verdict = evaluate_gate(needs, release=True)
    assert verdict["ok"] is False
    assert verdict["failed"] == [job]


def test_an_empty_classification_fails_closed():
    """detect succeeded but wrote no lanes: every ``if`` reads '' and the run is green over nothing."""
    verdict = evaluate_gate(green_needs(detect={"result": "success", "outputs": {}}))
    assert verdict["ok"] is False
    assert verdict["failed"] == []
    assert verdict["lane_errors"] == [
        "detect reported no lanes: every lane reads as false and the whole pipeline would skip"
    ]


@pytest.mark.parametrize("missing", sorted(required_results.CONSUMED_LANES))
def test_a_lane_the_classifier_never_reported_fails_closed(missing):
    outputs = {lane: "false" for lane in required_results.CONSUMED_LANES if lane != missing}
    verdict = evaluate_gate(green_needs(detect={"result": "success", "outputs": outputs}))
    assert verdict["ok"] is False
    assert verdict["lane_errors"] == [
        f"detect did not report lane {missing} as true/false: the job it selects "
        "would skip without a result"
    ]


@pytest.mark.parametrize("value", ["", "True", "1", "yes", None])
def test_a_lane_value_that_is_not_a_boolean_fails_closed(value):
    outputs = {lane: "false" for lane in required_results.CONSUMED_LANES}
    outputs["frontend"] = value
    verdict = evaluate_gate(green_needs(detect={"result": "success", "outputs": outputs}))
    assert verdict["ok"] is False
    assert len(verdict["lane_errors"]) == 1 and "frontend" in verdict["lane_errors"][0]


def test_a_lane_error_fails_the_gate_even_when_every_job_passed():
    outputs = {lane: "false" for lane in required_results.CONSUMED_LANES}
    del outputs["catalog"]
    verdict = evaluate_gate(green_needs(detect={"result": "success", "outputs": outputs}))
    assert verdict["failed"] == []
    assert verdict["ok"] is False


def test_a_boolean_lane_selects_its_job():
    """GitHub writes outputs as strings, but a caller passing a dict may hold booleans."""
    outputs = {lane: False for lane in required_results.CONSUMED_LANES}
    outputs["rust"] = True
    needs = green_needs(detect={"result": "success", "outputs": outputs},
                        **{"rust-tests": {"result": "skipped"}})
    assert evaluate_gate(needs)["failed"] == ["rust-tests"]


def test_an_unmapped_job_keeps_the_plain_policy():
    """A job the map does not know yet: success or an unselected skip passes, anything else fails."""
    assert evaluate_gate(green_needs(**{"osv-scanner": {"result": "skipped"}}))["ok"] is True
    assert evaluate_gate(green_needs(**{"osv-scanner": {"result": "skipped"}}), release=True)["ok"] is False
    verdict = evaluate_gate(green_needs(**{"osv-scanner": {"result": "failure"}}))
    assert verdict["failed"] == ["osv-scanner"]


def test_release_exclusion_policy():
    assert required_results.EXCLUDED_JOBS == frozenset()


@pytest.mark.parametrize("needs", [{}, None])
@pytest.mark.parametrize("release", [False, True])
def test_empty_needs_fails_closed(needs, release):
    assert evaluate_gate(needs, release=release) == {
        "ok": False, "failed": ["<no-needs>"], "allowed_skips": [], "lane_errors": [],
    }
    assert required_results.compact_results(needs) == {}


@pytest.mark.parametrize("release,overrides,code,report", [
    (True, {}, 0, "All checks passed"),
    (True, {"tests": {"result": "skipped"}, "repo-guards": {"result": "skipped"},
            "lint": {"result": "failure"}},
     1, "::error::3 job(s) failed: lint, repo-guards, tests"),
    (False, {"tests": {"result": "failure"}}, 1, "::error::1 job(s) failed: tests"),
    (False, {"detect": {"result": "success", "outputs": {}}}, 1,
     "::error::detect reported no lanes"),
])
def test_cli_stdin_exit_codes_and_output(tmp_path, release, overrides, code, report):
    output = tmp_path / "github-output.txt"
    needs = green_needs(**overrides)
    child = subprocess.run(
        [sys.executable, str(SCRIPT), *(["--release"] if release else [])],
        input=json.dumps(needs), capture_output=True, text=True, timeout=30,
        env={**os.environ, "GITHUB_OUTPUT": str(output)},
        check=False,
    )
    assert child.returncode == code, child.stderr
    assert report in child.stdout
    key, value = output.read_text(encoding="utf-8-sig").strip().split("=", 1)
    assert key == "needs-json"
    assert json.loads(value) == {name: info["result"] for name, info in needs.items()}
    assert f"{key}={value}" in child.stdout
    for name, result in overrides.items():
        assert f"{name}: {result['result']}" in child.stdout


# --allow-superseded: a cancelled duplicate pull_request run of one push.
_OWN = {"id": 1, "run_attempt": 1, "workflow_id": 7, "head_sha": "abc", "event": "pull_request",
        "status": "in_progress", "conclusion": None, "run_started_at": "2026-11-09T11:45:30Z",
        "head_branch": "fix/x", "head_repository": {"id": 99}}


def _cancelled_run():
    """The needs of a run cancelled before it classified anything: every job cancelled."""
    needs = {"detect": {"result": "cancelled", "outputs": {}}}
    for job in ALL_JOBS[1:]:
        needs[job] = {"result": "cancelled"}
    return needs


def _fake_fetch(runs, own=_OWN, attempt1="cancelled"):
    """Serve the runs API: filter by head_sha/event and paginate like GitHub."""
    calls = []
    listing = [own, *runs]

    def fetch(path):
        calls.append(path)
        if path == f"repos/o/r/actions/runs/{own['id']}":
            return own
        if path == f"repos/o/r/actions/runs/{own['id']}/attempts/1":
            return {"conclusion": attempt1}
        route, _, query = path.partition("?")
        assert route == "repos/o/r/actions/workflows/7/runs", path
        params = dict(urllib.parse.parse_qsl(query))
        matching = [run for run in listing if run.get("workflow_id") == 7
                    and all(run.get(k) == params[k] for k in ("head_sha", "event"))]
        size, page = int(params["per_page"]), int(params["page"])
        return {"total_count": len(matching),
                "workflow_runs": matching[(page - 1) * size:page * size]}
    return fetch, calls


def _run_main(monkeypatch, capsys, needs, argv, fetch, run_id=1):
    monkeypatch.setenv("GITHUB_REPOSITORY", "o/r")
    monkeypatch.setenv("GITHUB_RUN_ID", str(run_id))
    monkeypatch.delenv("GITHUB_OUTPUT", raising=False)
    monkeypatch.setattr(sys, "stdin", __import__("io").StringIO(json.dumps(needs)))
    code = required_results.main(argv, fetch=fetch)
    return code, capsys.readouterr().out


def _dup(**over):
    return {**_OWN, "id": 2, **over}


@pytest.mark.parametrize("other", [
    # pending: the twin waits in the concurrency group until this run's always() gate ends
    _dup(status="pending"), _dup(status="queued"), _dup(status="in_progress"),
    _dup(status="completed", conclusion="success"),
])
def test_cancelled_duplicate_passes_when_twin_run_is_live(monkeypatch, capsys, other):
    fetch, calls = _fake_fetch([other])
    code, out = _run_main(monkeypatch, capsys, _cancelled_run(), ["--allow-superseded"], fetch)
    assert code == 0
    assert "run 2 on the same head SHA" in out
    assert "::error::" not in out
    assert "detect: cancelled" in out
    assert len(calls) == 2


@pytest.mark.parametrize("other", [
    None,  # the cancelled run is alone (manual cancel, or superseded by a newer SHA)
    _dup(status="completed", conclusion="cancelled"),
    _dup(status="completed", conclusion="failure"),
    _dup(head_sha="def"), _dup(workflow_id=8), _dup(event="push"),
])
def test_cancelled_run_without_live_twin_still_fails(monkeypatch, capsys, other):
    fetch, _ = _fake_fetch([] if other is None else [other])
    code, out = _run_main(monkeypatch, capsys, _cancelled_run(), ["--allow-superseded"], fetch)
    assert code == 1
    assert "detect" in failed_jobs(out)


@pytest.mark.parametrize("other", [_dup(head_sha="def"), _dup(workflow_id=8), _dup(event="push")])
def test_find_superseding_run_ignores_a_twin_of_another_sha_workflow_or_event(other):
    # The client re-checks every key, so a listing the API failed to filter still cannot delegate.
    assert required_results.find_superseding_run(_OWN, [other]) is None


# Another PR on the same SHA (pull_requests is empty on fork runs, so the PR
# cannot be matched): its runs come from a different branch or head repository.
@pytest.mark.parametrize("own,other", [
    (_OWN, _dup(head_branch="other")),
    (_OWN, _dup(head_repository={"id": 100})),
    (_OWN, _dup(head_repository=None)),
    ({**_OWN, "head_repository": None}, _dup(head_repository=None)),
    ({**_OWN, "head_branch": None}, _dup(head_branch=None)),
])
def test_a_twin_from_another_branch_or_head_repository_cannot_carry_the_verdict(monkeypatch, capsys,
                                                                                 own, other):
    fetch, _ = _fake_fetch([other], own=own)
    code, out = _run_main(monkeypatch, capsys, _cancelled_run(), ["--allow-superseded"], fetch)
    assert code == 1
    assert "detect" in failed_jobs(out)


# A fork run held for approval: attempt 1 ran nothing, and once approved the
# lower-id twin can start later and cancel the higher-id one (#151184, #150842).
_APPROVED = {**_OWN, "id": 2, "run_attempt": 2}


@pytest.mark.parametrize("attempt1,other,code", [
    ("action_required", _dup(id=1, run_attempt=2, run_started_at="2026-11-09T11:45:33Z"), 0),
    # a real rerun of an attempt that ran never delegates
    ("cancelled", _dup(id=1, run_attempt=2, run_started_at="2026-11-09T11:45:33Z"), 1),
    # the twin started first, so it was the one cancelled (or cancelling nothing)
    ("action_required", _dup(id=1, run_attempt=2, run_started_at="2026-11-09T11:45:29Z"), 1),
])
def test_approved_fork_duplicate_delegates_to_the_later_starter(monkeypatch, capsys, attempt1,
                                                                 other, code):
    fetch, _ = _fake_fetch([other], own=_APPROVED, attempt1=attempt1)
    got, _ = _run_main(monkeypatch, capsys, _cancelled_run(), ["--allow-superseded"], fetch,
                       run_id=2)
    assert got == code


def test_a_higher_id_twin_that_started_earlier_cannot_carry_the_verdict():
    own = {**_OWN, "run_started_at": "2026-11-09T11:45:33Z"}
    assert required_results.find_superseding_run(own, [_dup()]) is None


@pytest.mark.parametrize("own,other", [
    # newer -> older: the older run cannot carry the verdict for the run that superseded it
    ({**_OWN, "id": 2}, _dup(id=1)),
    ({**_OWN, "id": 2}, _dup(id=1, status="completed", conclusion="success")),
    # a rerun of the cancelled run never delegates, even to a newer live twin
    ({**_OWN, "run_attempt": 2}, _dup()),
    ({**_OWN, "run_attempt": 3}, _dup()),
    ({**_OWN, "run_attempt": None}, _dup()),
])
def test_delegation_only_points_forward_from_a_first_attempt(monkeypatch, capsys, own, other):
    fetch, _ = _fake_fetch([other], own=own)
    code, out = _run_main(monkeypatch, capsys, _cancelled_run(), ["--allow-superseded"], fetch,
                          run_id=own["id"])
    assert code == 1
    assert "detect" in failed_jobs(out)


def _cancelled_twins(count, first_id=10):
    return [_dup(id=first_id + i, status="completed", conclusion="cancelled") for i in range(count)]


def test_successor_on_a_later_page_is_found(monkeypatch, capsys):
    fetch, calls = _fake_fetch([*_cancelled_twins(150), _dup(id=500)])
    code, out = _run_main(monkeypatch, capsys, _cancelled_run(), ["--allow-superseded"], fetch)
    assert code == 0
    assert "run 500 on the same head SHA" in out
    pages = [dict(urllib.parse.parse_qsl(c.partition("?")[2])) for c in calls[1:]]
    assert [p["page"] for p in pages] == ["1", "2"]
    assert all(p["event"] == "pull_request" and p["head_sha"] == "abc" for p in pages)


@pytest.mark.parametrize("twins,pages", [(150, 2), (98, 1), (2000, 10)])
def test_exhausted_pages_without_successor_fail(monkeypatch, capsys, twins, pages):
    # 2000 cancelled twins: the live run lies past the page bound and is never read.
    fetch, calls = _fake_fetch([*_cancelled_twins(twins), _dup(id=5000)] if twins == 2000
                               else _cancelled_twins(twins))
    code, out = _run_main(monkeypatch, capsys, _cancelled_run(), ["--allow-superseded"], fetch)
    assert code == 1
    assert "detect" in failed_jobs(out)
    assert len(calls) == 1 + pages


def test_api_error_on_a_later_page_fails_closed(monkeypatch, capsys):
    serve, _ = _fake_fetch([*_cancelled_twins(150), _dup(id=500)])

    def fetch(path):
        if "page=2" in path:
            raise OSError("api down")
        return serve(path)
    code, out = _run_main(monkeypatch, capsys, _cancelled_run(), ["--allow-superseded"], fetch)
    assert code == 1
    assert "keeping the failure" in out


def test_two_cancelled_duplicates_cannot_vouch_for_each_other(monkeypatch, capsys):
    # A (id 1) is cancelled by B (id 2); B is then cancelled while A's always() gate still
    # runs, so each gate sees the other run still in progress. At most one may pass.
    run_a = {**_OWN, "id": 1}
    run_b = {**_OWN, "id": 2}
    codes = {}
    for own, other in ((run_a, run_b), (run_b, run_a)):
        fetch, _ = _fake_fetch([other], own=own)
        codes[own["id"]], _ = _run_main(monkeypatch, capsys, _cancelled_run(),
                                        ["--allow-superseded"], fetch, run_id=own["id"])
    assert codes == {1: 0, 2: 1}


@pytest.mark.parametrize("needs", [
    green_needs(detect={"result": "failure", "outputs": {}}),
    green_needs(detect=lanes(python=True), **{"tests": {"result": "failure"},
                                              "tests-os": {"result": "cancelled"}}),
    {},
])
def test_real_failures_never_consult_the_api(monkeypatch, capsys, needs):
    def fetch(path):
        raise AssertionError(f"unexpected API call {path}")
    code, out = _run_main(monkeypatch, capsys, needs, ["--allow-superseded"], fetch)
    assert code == 1
    assert "::error::" in out


def _api_down(path):
    raise OSError("api down")


@pytest.mark.parametrize("fetch", [
    _api_down, lambda path: {}, lambda path: None,
    # a non-object runs page: AttributeError on .get must still print the report
    lambda path: _OWN if path.endswith("runs/1") else [],
])
def test_lookup_error_fails_closed(monkeypatch, capsys, fetch):
    code, out = _run_main(monkeypatch, capsys, _cancelled_run(), ["--allow-superseded"], fetch)
    assert code == 1
    assert "keeping the failure" in out
    assert "detect" in failed_jobs(out)


def test_without_flag_cancelled_duplicate_still_fails(monkeypatch, capsys):
    def fetch(path):
        raise AssertionError(path)
    code, _ = _run_main(monkeypatch, capsys, _cancelled_run(), [], fetch)
    assert code == 1


def test_release_rejects_allow_superseded(monkeypatch, capsys):
    with pytest.raises(SystemExit) as exc:
        _run_main(monkeypatch, capsys, _cancelled_run(), ["--release", "--allow-superseded"],
                  lambda path: None)
    assert exc.value.code == 2


# --- the gate against the workflow it gates ------------------------------------

def _ci_jobs():
    yaml = pytest.importorskip("hermes_yaml")
    root = SCRIPT.parents[2]
    return yaml.safe_load((root / ".github/workflows/ci.yaml").read_text(encoding="utf-8-sig"))["jobs"]


def test_every_job_the_gate_waits_for_has_a_lane_map():
    """A job with no entry would skip as an "unselected lane" whatever its lane says."""
    gate_needs = set(_ci_jobs()["all-checks-pass"]["needs"])
    assert gate_needs - set(ALL_JOBS) == set()
    assert set(ALL_JOBS) - gate_needs == set()


def test_every_lane_the_gate_reads_is_a_detect_output():
    declared = set(_ci_jobs()["detect"]["outputs"])
    assert set(required_results.CONSUMED_LANES) - declared == set()


@pytest.mark.parametrize("job", sorted(LANE_JOBS))
def test_the_lane_map_matches_the_job_condition(job):
    """The map mirrors ci.yaml's ``if:``; a lane added to one and not the other is a silent skip."""
    condition = _ci_jobs()[job]["if"]
    assert set(re.findall(r"outputs\.([a-z0-9_]+) ==", condition)) == set(LANE_JOBS[job])


def test_gate_scripts_run_from_the_gate_jobs_sparse_checkout(tmp_path):
    """The gate job checks out only its sparse list; a script import outside it would turn the
    required check red on every PR, and the report steps' failure would pass silently."""
    yaml = pytest.importorskip("hermes_yaml")
    root = SCRIPT.parents[2]
    gate = yaml.safe_load((root / ".github/workflows/ci.yaml").read_text(encoding="utf-8-sig"))["jobs"]["all-checks-pass"]
    sparse = next(s["with"]["sparse-checkout"] for s in gate["steps"] if "sparse-checkout" in s.get("with", {}))
    for rel in sparse.split():
        (tmp_path / rel).parent.mkdir(parents=True, exist_ok=True)
        if (root / rel).is_dir():
            shutil.copytree(root / rel, tmp_path / rel, ignore=shutil.ignore_patterns("__pycache__"))
        else:
            shutil.copy2(root / rel, tmp_path / rel)
    scripts = [s["run"] for s in gate["steps"] if "python3 scripts/" in s.get("run", "")]
    assert any("required_results.py" in run for run in scripts) and any("timings_report.py" in run for run in scripts)
    # -I -S: only the sparse tree, never the repo or an installed copy, as on the runner.
    env = {k: v for k, v in os.environ.items() if k != "GITHUB_OUTPUT"}
    verdict = subprocess.run([sys.executable, "-I", "-S", "scripts/ci/required_results.py"], cwd=tmp_path, env=env,
                             input=json.dumps(green_needs()), capture_output=True,
                             text=True, timeout=60, check=False)
    assert verdict.returncode == 0, verdict.stderr
    report = subprocess.run([sys.executable, "-I", "-S", "scripts/ci/timings_report.py", "--help"], cwd=tmp_path, env=env,
                            capture_output=True, text=True, timeout=60, check=False)
    assert report.returncode == 0, report.stderr


# ── draft pull requests: the test lanes skip on purpose ─────────────────────
# #591's gate failed with "2 job(s) failed: tests, tests-os" while both jobs
# were `skipped`: the lanes carry `draft == false` in their `if:` while
# `detect` reported the python lane true, so the gate read a deliberate skip as
# a hole. Only a skip is tolerated on a draft; everything else still fails.


@pytest.mark.parametrize("job", LANED_JOBS)
def test_a_draft_may_skip_a_selected_lane(job):
    lane = LANE_JOBS[job][0]
    needs = green_needs(detect=lanes(**{lane: True}))
    needs[job] = {"result": "skipped"}
    verdict = evaluate_gate(needs, draft=True)
    assert verdict == {"ok": True, "failed": [], "allowed_skips": [job], "lane_errors": []}


@pytest.mark.parametrize("job", LANED_JOBS)
@pytest.mark.parametrize("result", ["failure", "cancelled", "timed_out", "action_required"])
def test_a_draft_does_not_tolerate_a_real_failure(job, result):
    needs = green_needs(detect=lanes(**{LANE_JOBS[job][0]: True}))
    needs[job] = {"result": result}
    verdict = evaluate_gate(needs, draft=True)
    assert verdict["ok"] is False
    assert verdict["failed"] == [job]


@pytest.mark.parametrize("job", sorted(ALWAYS_JOBS))
def test_a_draft_does_not_tolerate_an_always_job_skip(job):
    """detect and repo-guards run on every event; a skip there is a broken pipeline."""
    needs = green_needs(**{job: {"result": "skipped"}})
    verdict = evaluate_gate(needs, draft=True)
    assert verdict["ok"] is False
    assert verdict["failed"] == [job]


def test_release_mode_ignores_draft():
    needs = green_needs(detect=lanes(python=True))
    needs["tests"] = {"result": "skipped"}
    assert evaluate_gate(needs, draft=True)["ok"] is True
    assert evaluate_gate(needs, release=True, draft=True)["ok"] is False


def test_a_draft_still_fails_on_an_empty_classification():
    verdict = evaluate_gate(green_needs(detect={"result": "success", "outputs": {}}), draft=True)
    assert verdict["ok"] is False
    assert verdict["lane_errors"]


def test_a_draft_still_fails_a_lane_that_never_reported():
    needs = green_needs(detect=lanes(python=True))
    del needs["tests"]
    verdict = evaluate_gate(needs, draft=True)
    assert verdict["ok"] is False
    assert verdict["failed"] == ["tests"]


def _run_cli(argv, needs):
    return subprocess.run(
        [sys.executable, str(SCRIPT), *argv],
        input=json.dumps(needs), capture_output=True, text=True, timeout=30,
        env={**os.environ, "GITHUB_OUTPUT": os.devnull}, check=False,
    )


def test_cli_draft_tolerates_a_selected_skip():
    needs = green_needs(detect=lanes(python=True))
    needs["tests"] = {"result": "skipped"}
    needs["tests-os"] = {"result": "skipped"}
    child = _run_cli(["--draft"], needs)
    assert child.returncode == 0, child.stderr
    assert "draft pull request" in child.stdout
    assert "job(s) failed" not in child.stdout


def test_cli_draft_still_fails_a_real_failure():
    needs = green_needs(detect=lanes(python=True))
    needs["tests"] = {"result": "failure"}
    child = _run_cli(["--draft"], needs)
    assert child.returncode == 1, child.stdout
    assert "::error::1 job(s) failed: tests" in child.stdout


@pytest.mark.parametrize("argv", [["--release", "--draft"], ["--release", "--allow-superseded"]])
def test_cli_rejects_conflicting_modes(argv):
    child = _run_cli(argv, green_needs())
    assert child.returncode == 2
    assert "never applies to release runs" in child.stderr


# ── --inherited-baseline: main's own reds do not block a pull request ──────
# main has been red since 2026-12-20 (four Python shards + Python lints), so
# every PR that touches Python ran six shards of inherited red and the required
# check went red on failures the PR never touched. With the flag, a required job
# that failed only on check runs main is ALSO failing does not block the run; a
# job that adds any failing check run main does not have still fails.

_MAIN_RED = {
    "jobs": [
        {"name": "Python tests / Run tests (1/6)", "conclusion": "failure"},
        {"name": "Python tests / Run tests (4/6)", "conclusion": "success"},
        {"name": "Repository guards / Repository guards", "conclusion": "success"},
        {"name": "Detect affected areas", "conclusion": "success"},
    ]
}


def _red_tests_needs():
    """A PR that touched Python: the `tests` job ran and failed."""
    needs = green_needs(detect=lanes(python=True))
    needs["tests"] = {"result": "failure"}
    return needs


def _main_runs(*runs):
    """main's newest completed runs, as the workflows listing returns them."""
    return [{"id": run, "event": "push"} if isinstance(run, int) else run for run in runs]


def _baseline_fetch(current, baseline=_MAIN_RED, main_run=42, older=()):
    """Serve this run, its job list, main's run listing and each baseline run's jobs.

    *older* is one job list per additional (older) main run, newest first; the
    baseline window is the newest run plus those.
    """
    newer = main_run if isinstance(main_run, dict) else {"id": main_run, "event": "push"}
    newer.setdefault("conclusion", "failure")
    extra = [{"id": 43 + i, "event": "push", "conclusion": "failure"} for i in range(len(older))]

    def fetch(path):
        if path == "repos/o/r/actions/runs/1":
            return _OWN
        route, _, query = path.partition("?")
        params = dict(urllib.parse.parse_qsl(query))
        if route == "repos/o/r/actions/workflows/7/runs":
            assert params["branch"] == "main" and params["status"] == "completed"
            return {"workflow_runs": [newer, *extra]}
        if route == "repos/o/r/actions/runs/1/jobs":
            assert params["page"] == "1"
            return current
        if route == f"repos/o/r/actions/runs/{newer['id']}/jobs":
            return baseline
        for i, jobs in enumerate(older):
            if route == f"repos/o/r/actions/runs/{43 + i}/jobs":
                return jobs
        raise AssertionError(path)
    return fetch


def test_an_inherited_failure_does_not_block_a_pull_request(monkeypatch, capsys):
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Python tests / Run tests (1/6)", "conclusion": "failure"}]}
    )
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], fetch)
    assert code == 0
    assert "Inherited from main, not introduced by this pull request: tests" in out
    assert "Python tests / Run tests (1/6)" in out
    assert "::error::" not in out
    assert "the only failures are inherited from main" in out


def test_a_failure_main_does_not_have_still_fails(monkeypatch, capsys):
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "failure"}]}
    )
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], fetch)
    assert code == 1
    assert "tests" in failed_jobs(out)
    assert "::error::Failing here but not on main: Python tests / Run tests (4/6)" in out


def test_one_new_failure_among_inherited_ones_still_fails(monkeypatch, capsys):
    """The excuse is per job, but it only covers the check runs main also fails."""
    fetch = _baseline_fetch({"jobs": [
        {"name": "Python tests / Run tests (1/6)", "conclusion": "failure"},
        {"name": "Python tests / Run tests (2/6)", "conclusion": "failure"},
    ]})
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], fetch)
    assert code == 1
    assert "Failing here but not on main: Python tests / Run tests (2/6)" in out


def test_a_job_that_failed_green_on_main_still_fails(monkeypatch, capsys):
    """repo-guards is always-on and green on main: a PR that breaks it is its own."""
    needs = green_needs()
    needs["repo-guards"] = {"result": "failure"}
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Repository guards / Repository guards", "conclusion": "failure"}]}
    )
    code, out = _run_main(monkeypatch, capsys, needs, ["--inherited-baseline"], fetch)
    assert code == 1
    assert "repo-guards" in failed_jobs(out)
    assert "Repository guards / Repository guards" in out


@pytest.mark.parametrize("result", ["cancelled", "skipped", "action_required"])
def test_only_a_real_failure_is_excused(monkeypatch, capsys, result):
    """A cancelled or never-run job is a pipeline state, not evidence about the code."""
    needs = _red_tests_needs()
    needs["tests"] = {"result": result}
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Python tests / Run tests (1/6)", "conclusion": result}]}
    )
    code, out = _run_main(monkeypatch, capsys, needs, ["--inherited-baseline"], fetch)
    assert code == 1
    assert "tests" in failed_jobs(out)


def test_a_failed_job_with_no_attributable_check_run_is_not_excused(monkeypatch, capsys):
    fetch = _baseline_fetch({"jobs": [{"name": "Something else", "conclusion": "failure"}]})
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], fetch)
    assert code == 1
    assert "tests" in failed_jobs(out)


def test_a_classification_error_never_consults_the_baseline(monkeypatch, capsys):
    """detect could not name the lanes: the strict verdict stands, no API call."""
    def fetch(path):
        raise AssertionError(f"unexpected API call {path}")
    code, out = _run_main(monkeypatch, capsys, green_needs(detect={"result": "success", "outputs": {}}),
                          ["--inherited-baseline"], fetch)
    assert code == 1
    assert "::error::detect reported no lanes" in out


@pytest.mark.parametrize("fetch", [
    _api_down,
    lambda path: {"workflow_runs": []},
    lambda path: {},
])
def test_an_unreadable_baseline_fails_closed(monkeypatch, capsys, fetch):
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], fetch)
    assert code == 1
    assert "keeping the failure" in out or "No completed run on main" in out
    assert "tests" in failed_jobs(out)


def test_without_the_flag_a_red_main_still_blocks(monkeypatch, capsys):
    def fetch(path):
        raise AssertionError(f"unexpected API call {path}")
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), [], fetch)
    assert code == 1
    assert "tests" in failed_jobs(out)


def test_release_rejects_inherited_baseline(monkeypatch, capsys):
    with pytest.raises(SystemExit) as exc:
        _run_main(monkeypatch, capsys, _red_tests_needs(), ["--release", "--inherited-baseline"],
                  lambda path: None)
    assert exc.value.code == 2


# --- the workflow the flag is wired into --------------------------------------

def _ci_doc():
    yaml = pytest.importorskip("hermes_yaml")
    root = SCRIPT.parents[2]
    return yaml.safe_load((root / ".github/workflows/ci.yaml").read_text(encoding="utf-8-sig"))


def _gate_step(step_id):
    gate = _ci_doc()["jobs"]["all-checks-pass"]
    return next(step for step in gate["steps"] if step.get("id") == step_id)


def test_every_gate_job_has_the_check_name_github_reports():
    """A stale prefix would silently stop excusing inherited failures."""
    jobs = _ci_doc()["jobs"]
    assert {job: jobs[job]["name"] for job in ALL_JOBS} == required_results.JOB_CHECK_NAMES


def test_the_baseline_flag_is_wired_into_pull_requests_only():
    run = _gate_step("evaluate")["run"]
    assert run.count("--inherited-baseline") == 1
    pull_request_branch = run.split('elif [ "$EVENT_NAME" = pull_request ]')[1].split("fi")[0]
    assert "--inherited-baseline" in pull_request_branch
    assert "--inherited-baseline" not in run.split('elif [ "$EVENT_NAME" = pull_request ]')[0]


def test_the_gate_job_may_read_the_actions_api():
    """The baseline and the job lists are Actions API reads."""
    assert _ci_doc()["jobs"]["all-checks-pass"]["permissions"]["actions"] == "read"


def test_main_gets_a_nightly_full_run():
    """The net under the scoped gate: every lane re-measured daily on main."""
    doc = _ci_doc()
    # YAML 1.1 reads the bare ``on:`` key as the boolean True (hermes_yaml keeps
    # that schema on purpose), so both spellings have to be looked for.
    triggers = doc.get("on") or doc.get(True) or {}
    assert any(job.get("cron") for job in triggers["schedule"])
    main_green = doc["jobs"]["main-green"]["if"]
    assert "schedule" in main_green and "push" in main_green


def test_a_dispatch_run_on_main_is_not_the_baseline(monkeypatch, capsys):
    """A release/dispatch run can be green where main's own push run is red."""
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Python tests / Run tests (1/6)", "conclusion": "failure"}]},
        main_run={"id": 77, "event": "workflow_dispatch"},
    )
    # The dispatch run's job list is what would be read; it must not be.
    def guarded(path):
        if path.startswith("repos/o/r/actions/runs/77/jobs"):
            raise AssertionError("a dispatch run became the baseline")
        return fetch(path)
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], guarded)
    assert code == 1
    assert "No completed push or nightly run on main" in out
    assert "tests" in failed_jobs(out)


def test_the_newest_push_run_wins_over_a_newer_dispatch(monkeypatch, capsys):
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Python tests / Run tests (1/6)", "conclusion": "failure"}]},
        main_run=42,
    )
    inner = fetch

    def two_runs(path):
        if path.startswith("repos/o/r/actions/workflows/7/runs"):
            return {"workflow_runs": [{"id": 91, "event": "workflow_dispatch"},
                                      {"id": 42, "event": "push"}]}
        return inner(path)
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], two_runs)
    assert code == 0
    assert "Inherited from main" in out


def test_a_flake_in_an_older_main_run_is_inherited(monkeypatch, capsys):
    """The newest main run passing a flaky check must not make every PR red on it."""
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "failure"}]},
        baseline={"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "success"}]},
        older=[{"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "failure"}]}],
    )
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], fetch)
    assert code == 0
    assert "Inherited from main" in out


def test_a_check_red_in_no_main_run_still_fails(monkeypatch, capsys):
    """Three green runs are three green runs: the PR introduced this one."""
    green = {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "success"}]}
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "failure"}]},
        baseline=green,
        older=[green, green],
    )
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], fetch)
    assert code == 1
    assert "Failing here but not on main: Python tests / Run tests (4/6)" in out


def test_only_the_newest_three_main_runs_count(monkeypatch, capsys):
    """A check red in the fourth-newest run is not inherited any more."""
    red = {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "failure"}]}
    green = {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "success"}]}
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "failure"}]},
        baseline=green,
        older=[green, green, red],
    )
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"], fetch)
    assert code == 1
    assert "Failing here but not on main" in out


def test_a_cancelled_run_on_main_does_not_use_up_the_window(monkeypatch, capsys):
    """A cancelled run measured nothing, so the window reaches past it."""
    red = {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "failure"}]}
    green = {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "success"}]}
    fetch = _baseline_fetch(
        {"jobs": [{"name": "Python tests / Run tests (4/6)", "conclusion": "failure"}]},
        baseline=green,
        older=[red, green],
    )
    inner = fetch

    def with_cancelled(path):
        if path.startswith("repos/o/r/actions/workflows/7/runs"):
            listed = inner(path)["workflow_runs"]
            cancelled = {"id": 99, "event": "push", "conclusion": "cancelled"}
            return {"workflow_runs": [cancelled, *listed]}
        return inner(path)
    code, out = _run_main(monkeypatch, capsys, _red_tests_needs(), ["--inherited-baseline"],
                          with_cancelled)
    assert code == 0
    assert "Inherited from main" in out


def test_a_job_whose_workflow_cannot_run_is_not_required_but_still_fails():
    """tests-os: a skip is the only outcome a pull request can produce there."""
    assert LANE_JOBS["tests-os"] == ()
    skipped = evaluate_gate(green_needs(**{"tests-os": {"result": "skipped"}}))
    assert skipped["ok"] is True and skipped["allowed_skips"] == ["tests-os"]
    broken = evaluate_gate(green_needs(**{"tests-os": {"result": "failure"}}))
    assert broken["ok"] is False and broken["failed"] == ["tests-os"]
    # A release still demands it: that is the run where its jobs can execute.
    assert evaluate_gate(green_needs(**{"tests-os": {"result": "skipped"}}), release=True)["ok"] is False


def test_the_os_specific_workflow_refuses_a_pull_request():
    """The reason tests-os carries no lane: every job in it needs another event."""
    yaml = pytest.importorskip("hermes_yaml")
    root = SCRIPT.parents[2]
    doc = yaml.safe_load((root / ".github/workflows/tests-os.yml").read_text(encoding="utf-8-sig"))
    for name, job in doc["jobs"].items():
        assert "pull_request" in str(job.get("if", "")), name


def test_the_gate_selects_no_job_by_a_lane_its_workflow_refuses():
    """A lane that can only produce a skip is a gate that can never pass."""
    tests_os = _ci_doc()["jobs"]["tests-os"]["if"]
    assert "outputs." not in tests_os
    assert "release" in tests_os and "workflow_dispatch" in tests_os
