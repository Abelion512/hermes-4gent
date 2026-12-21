"""Linux-only guard for the CI lanes that still carry an OS matrix.

The fork runs Linux only, but the workflows keep upstream's macOS and Windows
entries: deleting them would turn every reconcile with upstream into a conflict.
What stops those legs is a job-level ``if:`` gate, so a skipped job takes no
runner and holds no queue slot.

That makes the gate the load-bearing line. This test fails if it disappears, and it
fails if a Windows or macOS job loses its stop condition, so a reconcile cannot
quietly start the non-Linux lanes again.

The gate is the ``non_linux_lanes`` input, not a ``matrix`` test: GitHub rejects
``matrix`` in a job-level ``if:`` ("Unrecognized named-value: 'matrix'", which failed
the whole ci.yaml run at startup), so the condition cannot name the matrix leg it is
skipping. The gate must be a positive ``inputs.non_linux_lanes`` conjunct (or an
exact ``${{ false }}``), off by default, and no caller anywhere passes it true.

Coverage is transitive: every workflow reachable from ci.yaml through ``uses:``
callees is scanned, including callees of callees (tests-os.yml calls
windows-install-update-e2e.yml). A job whose runner cannot be read statically
(dynamic ``matrix.runner``/``fromJSON`` expressions) fails closed unless it is
gated. The one deliberate exception is the manual-dispatch entry point in
``_MANUAL_DISPATCH_ALLOWLIST`` below.
"""

from __future__ import annotations

import importlib.util
import io
import re
import sys
from pathlib import Path

import pytest
from ruamel.yaml import YAML

from tests.ci import _gha_expr as gha

ROOT = Path(__file__).resolve().parents[2]
WORKFLOWS = ROOT / ".github" / "workflows"

NON_LINUX_MARKERS = ("macos", "windows")
#: The workflow_call input that gates every non-Linux leg. No caller sets it true.
SWITCH = "non_linux_lanes"
SWITCH_REF = f"inputs.{SWITCH}"

#: The single intentional manual-dispatch entry point left ungated by default.
#: windows-install-update-e2e.yml is reachable on automatic events only through
#: tests-os.yml, whose caller job is switch-gated, and its own ``push`` trigger
#: is excluded by its condition. Running it directly
#: (``gh workflow run windows-install-update-e2e.yml -f strict_acceptance=...``)
#: is the documented acceptance/sabotage-proof path, guarded by
#: test_update_ci_routing.py::test_windows_install_update_dispatch_alone_sets_strict.
#: ``test_manual_dispatch_allowlist_is_narrow`` re-proves those bounds, so an
#: entry here cannot silently widen to automatic events.
_MANUAL_DISPATCH_ALLOWLIST = {("windows-install-update-e2e.yml", "install-update")}

#: Non-Linux *target* scans allowed outside the stop condition: the two shipped Rust
#: targets. Both analyse #[cfg(windows)] / #[cfg(target_os = "macos")] code on a Linux
#: runner (``codeql-scan.yml``), and both are gated on the classifier's ``rust`` lane, so a
#: pull request that does not touch Rust runs neither. The runner guard above still applies
#: to the job itself: this entry excuses a target scan, never a runner.
#: ``test_the_path_gated_target_scan_allowlist_is_narrow`` re-proves those bounds.
_PATH_GATED_TARGET_SCAN_ALLOWLIST = {
    ("codeql.yml", "analyze-rust-windows"): (
        "analyses x86_64-pc-windows-msvc on ubuntu-24.04 through codeql-scan.yml, "
        "gated on the rust lane so a non-Rust pull request runs no shipped-target scan"
    ),
    ("codeql.yml", "analyze-rust-macos"): (
        "analyses aarch64-apple-darwin on ubuntu-24.04 through codeql-scan.yml, "
        "gated on the rust lane for the same reason"
    ),
}


def _load(filename: str) -> dict:
    yaml = YAML(typ="base")
    return yaml.load((WORKFLOWS / filename).read_text(encoding="utf-8")) or {}


def _uses_target(job: dict) -> str:
    uses = str((job or {}).get("uses") or "")
    if uses.startswith("./.github/workflows/"):
        return uses.rsplit("/", 1)[-1]
    return ""


def _ci_lane_files() -> list[str]:
    """ci.yaml plus everything it transitively calls via ``uses:`` (BFS).

    Release and desktop-artifact pipelines are out of scope (never reached from
    ci.yaml): they build Windows/macOS deliverables the release gate depends on.
    Transitivity matters: tests-os.yml calls windows-install-update-e2e.yml, and
    that callee's Windows job must not escape just because ci.yaml never names it.
    """
    seen = {"ci.yaml"}
    queue = ["ci.yaml"]
    while queue:
        filename = queue.pop(0)
        for job in (_load(filename).get("jobs") or {}).values():
            target = _uses_target(job or {})
            if target and target not in seen:
                seen.add(target)
                queue.append(target)
    return sorted(seen)


def _workflows() -> list[tuple[str, dict]]:
    return [(filename, _load(filename)) for filename in _ci_lane_files()]


def _all_workflow_files() -> list[str]:
    return sorted(p.name for p in WORKFLOWS.glob("*.yml")) + sorted(
        p.name for p in WORKFLOWS.glob("*.yaml")
    )


def _jobs() -> list[tuple[str, str, dict]]:
    out = []
    for filename, data in _workflows():
        for name, job in (data.get("jobs") or {}).items():
            out.append((filename, name, job or {}))
    return out


def _on(data: dict) -> dict:
    on = data.get("on")
    if on is None:
        on = data.get(True)  # YAML 1.1 ``on`` loads as boolean True.
    return on or {}


def _workflow_call_inputs(data: dict) -> dict:
    call = _on(data).get("workflow_call") or {}
    return call.get("inputs") or {}


def _matrix(job: dict):
    return ((job.get("strategy") or {}).get("matrix"))


def _matrix_runner_labels(job: dict) -> list[str]:
    """Runner labels a matrix can produce: ``include[].runner``, ``include[].os``/``runs-on``, ``os``/``runner`` axes."""
    matrix = _matrix(job) or {}
    if not isinstance(matrix, dict):
        return []
    labels: list[str] = []
    for entry in matrix.get("include") or []:
        if isinstance(entry, dict):
            for key in ("runner", "os", "runs-on"):
                if key in entry:
                    labels.append(str(entry[key]))
    for key in ("os", "runner"):
        values = matrix.get(key)
        if isinstance(values, list):
            labels.extend(str(value) for value in values)
        elif values is not None and not isinstance(values, dict):
            labels.append(str(values))
    return labels


def _runs_on(job: dict) -> str:
    runs_on = job.get("runs-on")
    if isinstance(runs_on, list):
        return " ".join(str(value) for value in runs_on)
    return str(runs_on or "")


def _condition(job: dict) -> str:
    return str(job.get("if") or "")


def _normalised_condition(job: dict) -> str:
    raw = _condition(job).strip()
    if raw.startswith("${{") and raw.endswith("}}"):
        raw = raw[3:-2].strip()
    return re.sub(r"\s+", "", raw).lower()


def _top_level_conjuncts(norm: str) -> list[str]:
    """Split a condition on the ``&&`` operators that sit at paren depth zero."""
    terms: list[str] = []
    depth = 0
    start = 0
    i = 0
    while i < len(norm):
        char = norm[i]
        if char == "(":
            depth += 1
        elif char == ")":
            depth -= 1
        elif depth == 0 and norm.startswith("&&", i):
            terms.append(norm[start:i].strip())
            i += 2
            start = i
            continue
        i += 1
    terms.append(norm[start:].strip())
    return terms


def _is_switch_gated(job: dict) -> bool:
    """True only for a positive switch conjunct: ``inputs.non_linux_lanes`` as a whole ``&&`` term.

    Substring presence is not proof: ``!inputs.non_linux_lanes``, ``== false`` and
    ``|| true`` all mention the switch yet run with it off. A term that is a
    disjunction is never the switch on its own, so only an exact top-level
    ``inputs.non_linux_lanes`` conjunct counts; the other conjuncts may carry
    their own ``||`` inside parentheses, because the switch still has to be true
    for the whole condition to be.
    """
    norm = _normalised_condition(job)
    if not norm:
        return False
    return any(term.strip().strip("()").strip() == SWITCH_REF for term in _top_level_conjuncts(norm))


def _is_exactly_false(job: dict) -> bool:
    """True only for the unconditional stop ``${{ false }}`` (no extra terms)."""
    return _normalised_condition(job) == "false"


def _is_stopped(job: dict) -> bool:
    return _is_exactly_false(job) or _is_switch_gated(job)


def _is_non_linux(text: str) -> bool:
    lowered = text.lower()
    return any(marker in lowered for marker in NON_LINUX_MARKERS)


def _job_runs_non_linux(job: dict) -> bool:
    """Direct-runner evidence: a non-Linux matrix label or a non-Linux ``runs-on`` (literal or in an expression)."""
    if any(_is_non_linux(label) for label in _matrix_runner_labels(job)):
        return True
    return _is_non_linux(_runs_on(job))


def _unreadable_runs_on(job: dict) -> str | None:
    """Fail-closed reason a non-literal ``runs-on`` cannot be proven Linux-only, else None.

    A ``matrix.runner``/``matrix.os`` reference is readable only when every label
    the matrix can produce is a literal; a dynamic (non-dict or expression)
    matrix, or an expression with no runner literal at all (e.g.
    ``${{ inputs.runner }}``), is unreadable. Ternary expressions whose quoted
    literals are all readable (the ubuntu ternaries) pass here and are judged by
    the non-Linux substring check instead.
    """
    runs_on = _runs_on(job)
    if not runs_on or "${{" not in runs_on:
        return None
    lowered = runs_on.lower()
    matrix = _matrix(job)
    # Any matrix reference counts, not only ``matrix.runner``/``matrix.os``: the release lanes
    # name the runner through a list-of-dicts axis (``matrix.target.runner``), which only
    # ``_repo_wide_labels`` can read. A matrix whose labels are all readable literals is judged
    # by the non-Linux substring check instead of being called unreadable.
    if "matrix." in lowered:
        labels = _repo_wide_labels(job)
        if any("${{" in label for label in labels):
            return "runs-on selects the runner from a matrix whose labels cannot be read statically"
        if labels:
            return None
        # No axis carries the runner (the ternary picks it by comparing matrix values), so the
        # expression is judged by its own literals: the ubuntu-only ternaries stay readable, and
        # one with no literal at all does not.
        if not isinstance(matrix, dict) or not re.findall(r"'[^']+'|\"[^\"]+\"", runs_on):
            return "runs-on compares matrix values but carries no readable runner literal"
        return None
    if "fromjson" in lowered:
        return "runs-on is built with fromJSON and carries no readable runner literal"
    if not re.findall(r"'[^']+'|\"[^\"]+\"", runs_on):
        return "non-literal runs-on with no readable runner literal"
    return None


def _os_matrix_jobs():
    for filename, name, job in _jobs():
        labels = _matrix_runner_labels(job)
        if any(_is_non_linux(label) for label in labels):
            yield filename, name, job, labels


def _callee_escapes_by_default(filename: str, seen: frozenset[str] = frozenset()) -> bool:
    """True if calling this workflow (workflow_call) can start a non-Linux runner by default.

    A direct non-Linux job escapes unless stopped (exact ``false`` or positive
    switch conjunct); the manual-dispatch allowlist entry counts as escaping on
    the workflow_call path, so its caller must gate. A ``uses:`` job escapes via
    its callee unless the caller job itself is stopped.
    """
    if filename in seen:
        return False
    seen = seen | {filename}
    for job in (_load(filename).get("jobs") or {}).values():
        job = job or {}
        target = _uses_target(job)
        if target:
            if _callee_escapes_by_default(target, seen) and not _is_stopped(job):
                return True
        elif _job_runs_non_linux(job) and not _is_stopped(job):
            return True
    return False


def test_every_os_matrix_job_is_gated_on_the_linux_only_switch():
    """A job whose matrix can produce a macOS or Windows runner must be gated off."""
    offenders = []
    for filename, name, job, labels in _os_matrix_jobs():
        if not _is_stopped(job):
            offenders.append(f"{filename}:{name} (matrix {labels}, if: {_condition(job) or '<none>'})")
        if "matrix" in _condition(job).lower():
            offenders.append(f"{filename}:{name} names `matrix` in a job-level if, which GitHub rejects")
    assert offenders == [], (
        "these jobs keep a macOS/Windows matrix entry but no Linux-only gate, so the "
        "non-Linux legs would start: " + "; ".join(offenders)
    )


def _literal_bool(value) -> str:
    text = str(value).strip().lower()
    if text.startswith("${{") and text.endswith("}}"):
        text = text[3:-2].strip()
    return text


def test_the_linux_only_switch_defaults_to_off():
    """Every workflow declaring the switch defaults it off, and no caller passes it true.

    All declaring workflows are checked (no early return after the first), and
    every caller job in every workflow file that calls a declaring workflow is
    checked: passing the switch with anything but a literal ``false`` fails
    closed, since an expression could evaluate true at runtime.
    """
    lane_files = _ci_lane_files()
    declaring = [
        filename
        for filename, data in _workflows()
        if SWITCH in _workflow_call_inputs(data)
    ]
    assert declaring, f"no workflow in {lane_files} declares the {SWITCH} input"
    for filename in declaring:
        spec = _workflow_call_inputs(_load(filename))[SWITCH] or {}
        # The base loader keeps scalars as strings.
        assert str(spec.get("type")) == "boolean", (filename, spec)
        assert _literal_bool(spec.get("default")) == "false", (filename, spec)

    declaring_set = set(declaring)
    offenders = []
    for filename in _all_workflow_files():
        for name, job in ((_load(filename).get("jobs") or {}).items()):
            job = job or {}
            if _uses_target(job) not in declaring_set:
                continue
            with_block = job.get("with") or {}
            if SWITCH in with_block and _literal_bool(with_block[SWITCH]) != "false":
                offenders.append(
                    f"{filename}:{name} passes {SWITCH}={with_block[SWITCH]!r} to {_uses_target(job)}"
                )
    assert offenders == [], (
        f"a caller passes the {SWITCH} switch true, starting every gated leg: " + "; ".join(offenders)
    )


def test_every_fixed_non_linux_job_is_stopped():
    """Fixed, dynamic-matrix and reusable-workflow jobs alike must be stopped on non-Linux runners.

    Covers: literal ``runs-on``, non-Linux literals inside runner expressions,
    matrix labels, unreadable dynamic runners (fail closed), and ``uses:`` jobs
    whose callee can start a non-Linux runner by default. The single
    manual-dispatch allowlist entry is validated separately and skipped here.
    """
    offenders = []
    found_non_linux = 0
    for filename, name, job in _jobs():
        if (filename, name) in _MANUAL_DISPATCH_ALLOWLIST:
            found_non_linux += 1
            continue
        target = _uses_target(job)
        if target:
            if _callee_escapes_by_default(target) and not _is_stopped(job):
                offenders.append(
                    f"{filename}:{name} calls {target}, which can start a non-Linux runner, "
                    f"but its own if: {_condition(job) or '<none>'} does not stop it"
                )
            continue
        unreadable = _unreadable_runs_on(job)
        if unreadable and not _is_stopped(job):
            offenders.append(f"{filename}:{name} (runs-on: {_runs_on(job)}, if: {_condition(job) or '<none>'}): {unreadable}")
            continue
        if _job_runs_non_linux(job):
            found_non_linux += 1
            if not _is_stopped(job):
                offenders.append(f"{filename}:{name} (runs-on: {_runs_on(job)}, if: {_condition(job) or '<none>'})")
    assert found_non_linux, "scan found no non-Linux job at all; the guard would be vacuous"
    assert offenders == [], (
        "these jobs can start a macOS/Windows runner with no stop condition: " + "; ".join(offenders)
    )


def test_manual_dispatch_allowlist_is_narrow():
    """The one allowlisted job stays a manual-dispatch-only entry point.

    Its workflow must offer ``workflow_dispatch`` and not ``pull_request``; its
    condition must be exactly ``github.event_name != 'push'`` (push stopped);
    and every caller of that workflow in any workflow file must itself be
    stopped, so the workflow_call path cannot smuggle it into automatic CI.
    """
    assert _MANUAL_DISPATCH_ALLOWLIST, "allowlist emptied; routes to the generic stopped check instead"
    lane_files = set(_ci_lane_files())
    jobs = {(filename, name): job for filename, name, job in _jobs()}
    for filename, name in sorted(_MANUAL_DISPATCH_ALLOWLIST):
        assert filename in lane_files, f"allowlisted {filename} is not reached from ci.yaml"
        job = jobs.get((filename, name))
        assert job is not None, f"allowlisted job {filename}:{name} no longer exists"
        assert _job_runs_non_linux(job), f"allowlisted job {filename}:{name} no longer runs non-Linux; drop the entry"
        triggers = _on(_load(filename))
        assert "workflow_dispatch" in triggers, f"{filename} lost its manual-dispatch trigger"
        assert "pull_request" not in triggers, f"{filename} gained a pull_request trigger"
        assert _normalised_condition(job) == "github.event_name!='push'", (
            f"{filename}:{name} condition widened beyond excluding push: {_condition(job)!r}"
        )
        for caller_file in _all_workflow_files():
            for caller_name, caller_job in ((_load(caller_file).get("jobs") or {}).items()):
                caller_job = caller_job or {}
                if _uses_target(caller_job) == filename:
                    assert _is_stopped(caller_job), (
                        f"{caller_file}:{caller_name} calls allowlisted {filename} without a stop condition"
                    )


def test_the_os_matrix_still_carries_upstreams_non_linux_entries():
    """The entries stay on purpose; this asserts the reconcile kept them, so the filter
    above keeps being exercised rather than silently matching nothing."""
    os_matrix = [
        (filename, name, labels)
        for filename, name, job, labels in _os_matrix_jobs()
    ]
    assert os_matrix, (
        "no workflow has a macOS/Windows matrix entry any more. Either upstream changed "
        "and this guard is now vacuous, or a reconcile dropped the entries the filter "
        "protects. Re-check tests-os.yml before deleting this test."
    )
    labels = [label.lower() for _f, _n, found in os_matrix for label in found]
    assert any("macos" in label for label in labels), labels
    assert any("windows" in label for label in labels), labels


# ---------------------------------------------------------------------------
# Repo-wide sweep: every workflow file, not only the lanes ci.yaml reaches.
#
# The ci-lane guard above covers what a pull request starts. These tests cover
# the rest of .github/workflows, so a non-Linux job cannot appear in a release,
# dispatch or standalone workflow either without either a stop condition or an
# entry here that says what it ships.
# ---------------------------------------------------------------------------

#: Non-Linux jobs that stay on purpose, with the deliverable each one produces or
#: verifies. Gating one of these would leave the release gate with nothing to
#: ship for that platform, so they run when their own workflow asks for them.
#: The sweep below fails on any other non-Linux job, which is what keeps this
#: list from silently growing: a new one has to be argued for here.
_FUNCTIONAL_NON_LINUX_JOBS = {
    ("bootstrap-installer-build.yml", "windows-x64"): "builds and signs Hermes-Setup.exe (Windows x64)",
    ("bootstrap-installer-build.yml", "macos-arm64"): "builds, signs and notarizes Hermes-Setup.dmg (macOS arm64)",
    ("desktop-bundle-smoke.yml", "smoke"): "installs and chats with the bundle on the platform that built it",
    ("desktop-deps-warm.yml", "warm"): "warms the win32-arm64 dependency cache; its condition limits it to the upstream repo, so this fork never starts it",
    ("desktop-release-win32-bundle.yml", "assemble-win32-bundle"): "assembles the Windows installer bundle for a release",
    ("install-e2e-macos-bundled.yml", "bundled-e2e"): "installs the packaged macOS app and runs its E2E",
    ("install-e2e-macos-run.yml", "gui-e2e"): "drives the macOS desktop installer GUI E2E",
    ("install-e2e-windows-bundled.yml", "bundled-e2e"): "installs the packaged Windows app and runs its E2E",
    ("install-e2e-windows-run.yml", "e2e"): "drives the Windows installer E2E",
    ("install-e2e.yml", "prepare-inputs"): "prepares each install-E2E leg's inputs (ffmpeg, ripgrep, the platform asset) on that leg's own platform",
    ("windows-bundle-sdk.yml", "windows-bundle-tools"): "builds the cold Windows bundle SDK; its condition keeps it off pull requests",
    ("windows-desktop-attach-e2e.yml", "attach"): "attaches a real Windows desktop and runs the attach E2E; its condition keeps it off push",
    ("windows-install-update-e2e.yml", "install-update"): "the Windows install/update acceptance path; the ci-lane guard already holds it to manual dispatch",
    ("windows-venv-e2e.yml", "venv-holder-e2e"): "holds a Windows venv to prove the venv path; its condition keeps it off push",
    ("pm-bundle.yml", "bundle"): "packages the PM bundle per target; on pull requests and pushes the matrix resolves to linux-x64 only, and the darwin/arm legs belong to the release path",
    ("install-e2e-run.yml", "e2e"): "the OS-agnostic install-E2E driver, which runs on whichever runner its caller passes",
    ("sign-pm-inputs.yml", "sign"): "signs the pinned Windows PM inputs; its if: pins github.repository to the upstream repository, so this fork never starts it",
}


def _repo_wide_labels(job: dict) -> list[str]:
    """Runner labels a job can produce, including a matrix axis written as a list of dicts.

    ``matrix.target`` in the release pipelines is a list of ``{label, runner}`` entries;
    ``_matrix_runner_labels`` only reads ``include`` and the plain ``os``/``runner`` axes,
    so without this those jobs look dynamic and would escape the sweep.
    """
    labels = list(_matrix_runner_labels(job))
    matrix = _matrix(job)
    if isinstance(matrix, dict):
        for value in matrix.values():
            if not isinstance(value, list):
                continue
            for entry in value:
                if isinstance(entry, dict):
                    for key in ("runner", "os", "runs-on"):
                        if key in entry:
                            labels.append(str(entry[key]))
    return labels


def _repo_wide_verdict(job: dict) -> tuple[str, list[str]]:
    """``non-linux``, ``linux`` or ``unreadable`` for a job, plus the labels it can produce.

    A label that is itself an expression (``${{ fromJSON(...) }}``, a list-of-dicts axis whose
    ``runner`` is an expression) reads as Linux by substring alone, and so does a readable
    matrix paired with a ``runs-on`` built from ``fromJSON(vars.runner)``. Both prove nothing
    about the platform, so they fail closed as ``unreadable`` instead of passing as ``linux``.
    """
    labels = _repo_wide_labels(job)
    if any("${{" in label for label in labels) or _unreadable_runs_on(job):
        return "unreadable", labels
    if labels:
        return ("non-linux" if any(_is_non_linux(label) for label in labels) else "linux"), labels
    if _is_non_linux(_runs_on(job)):
        return "non-linux", labels
    return "linux", labels


def _repo_wide_jobs():
    for filename in _all_workflow_files():
        for name, job in (_load(filename).get("jobs") or {}).items():
            yield filename, name, job or {}


def test_every_non_linux_job_repo_wide_is_stopped_or_functional():
    """No workflow may start a macOS or Windows runner without a stop or a reason here."""
    offenders = []
    seen = 0
    for filename, name, job in _repo_wide_jobs():
        verdict, labels = _repo_wide_verdict(job)
        if verdict == "linux":
            continue
        seen += 1
        if _is_stopped(job) or (filename, name) in _FUNCTIONAL_NON_LINUX_JOBS:
            continue
        offenders.append(
            f"{filename}:{name} ({verdict}: {labels or _runs_on(job)}, if: {_condition(job) or '<none>'})"
        )
    assert seen >= 20, f"the sweep found only {seen} non-Linux jobs; it would be vacuous"
    assert offenders == [], (
        "these jobs can start a macOS/Windows runner with no stop condition and no "
        "entry in _FUNCTIONAL_NON_LINUX_JOBS: " + "; ".join(offenders)
    )


def _pm_bundle_pr_path_is_linux_only() -> bool:
    """pm-bundle's automatic path resolves to the linux-x64 leg only.

    Its matrix is a ternary: a pull request takes the linux-x64 literal, the release path takes
    the full target list. A new automatic trigger, or a change to that branch, is what would
    make the allowlist entry stale, so both are re-proved here rather than trusted.
    """
    doc = _load("pm-bundle.yml")
    if set(_on(doc)) - {"workflow_call", "workflow_dispatch", "pull_request"}:
        return False
    matrix = str(((doc["jobs"]["bundle"].get("strategy") or {}).get("matrix")) or "")
    # The matrix is a ternary of two fromJSON lists: the first is the pull_request/push branch,
    # the second the release targets. Splitting on "||" would cut inside the ternary's own
    # condition, so the literals are read in order instead.
    literals = re.findall(r'\[\{"label".*?\}\]', matrix)
    if not literals:
        return False
    automatic = literals[0]
    return "linux-x64" in automatic and not _is_non_linux(automatic)


def _install_e2e_run_is_call_only() -> bool:
    """install-e2e-run has no trigger of its own, so a non-Linux runner arrives only from a caller."""
    return set(_on(_load("install-e2e-run.yml"))) == {"workflow_call"}


def _desktop_darwin_release_is_candidate_call_only() -> bool:
    """The macOS release bundle runs only from a release-candidate call, never from a PR or a push."""
    job = _load("desktop-bundled-release.yml")["jobs"]["build-darwin-arm64-release"]
    condition = str(job.get("if") or "")
    return "inputs.release-phase == 'candidate'" in condition and "startsWith(inputs.tag, 'commit.')" in condition


def _desktop_darwin_commit_bundle_follows_validate() -> bool:
    """The macOS commit bundle runs only behind the claim-admitting validate job, never on a PR or push."""
    job = _load("desktop-bundled-release.yml")["jobs"]["build-darwin-arm64-commit"]
    condition = str(job.get("if") or "")
    return (
        "needs.validate.result == 'success'" in condition
        and "needs.validate.outputs.darwin-arm64 == 'true'" in condition
    )


#: For an allowlisted job whose runner cannot be read statically, the bound its reason claims,
#: re-proved here. Without this an unreadable entry goes stale with no test failing, which is
#: the opposite of what the currency check is for.
_UNREADABLE_ENTRY_BOUNDS = {
    ("pm-bundle.yml", "bundle"): _pm_bundle_pr_path_is_linux_only,
    ("install-e2e-run.yml", "e2e"): _install_e2e_run_is_call_only,
}


def test_the_functional_non_linux_allowlist_is_current():
    """Each entry still names a live, ungated, non-Linux job, and says what it ships."""
    jobs = {(filename, name): job for filename, name, job in _repo_wide_jobs()}
    for key, reason in _FUNCTIONAL_NON_LINUX_JOBS.items():
        assert key in jobs, f"allowlisted {key[0]}:{key[1]} no longer exists; drop the entry"
        job = jobs[key]
        verdict, _labels = _repo_wide_verdict(job)
        assert verdict != "linux", f"{key[0]}:{key[1]} no longer runs non-Linux; drop the entry"
        assert not _is_stopped(job), f"{key[0]}:{key[1]} is now gated; drop the allowlist entry"
        assert len(reason.split()) >= 4, f"{key[0]}:{key[1]} needs a reason, not a label"
        if verdict == "unreadable":
            bound = _UNREADABLE_ENTRY_BOUNDS.get(key)
            assert bound is not None, (
                f"{key[0]}:{key[1]} cannot be read statically and pins no bound; state what its "
                "reason claims and prove it here"
            )
            assert bound(), f"{key[0]}:{key[1]} no longer matches the bound its reason claims: {reason}"
    stale = sorted(set(_UNREADABLE_ENTRY_BOUNDS) - set(_FUNCTIONAL_NON_LINUX_JOBS))
    assert stale == [], f"a pinned bound names an entry that is not allowlisted: {stale}"


def _rust_target_legs():
    """(filename, job name, job, target) for every job that scans a non-Linux Rust target.

    The legs are a ``with:`` input of a reusable-workflow call, not a matrix entry, so both
    shapes are read: the call's ``with.rust-target`` and a matrix ``rust-target``.
    """
    for filename, name, job in _repo_wide_jobs():
        targets = []
        with_block = job.get("with")
        if isinstance(with_block, dict) and with_block.get("rust-target"):
            targets.append(str(with_block["rust-target"]))
        matrix = _matrix(job)
        if isinstance(matrix, dict):
            for entry in (matrix.get("include") or []):
                if isinstance(entry, dict) and entry.get("rust-target"):
                    targets.append(str(entry["rust-target"]))
        for target in targets:
            if any(marker in target.lower() for marker in ("macos", "darwin", "windows")):
                yield filename, name, job, target


def test_every_non_linux_target_leg_is_gated():
    """CodeQL's shipped-target Rust scans run on Linux runners but analyse macOS/Windows
    code, so the runner sweep above cannot see them. They are the same hazard: an
    ungated reconcile would start them on every pull request."""
    offenders = []
    seen_targets: list[str] = []
    for filename, name, job, target in _rust_target_legs():
        seen_targets.append(target.lower())
        if (filename, name) in _PATH_GATED_TARGET_SCAN_ALLOWLIST:
            continue
        if not _is_stopped(job):
            offenders.append(f"{filename}:{name} ({target}, if: {_condition(job) or '<none>'})")
    seen = len(seen_targets)
    assert seen, "no non-Linux rust-target leg found; the CodeQL gate would go untested"
    assert any("windows" in target for target in seen_targets), seen_targets
    assert any("darwin" in target or "macos" in target for target in seen_targets), (
        f"the macOS target leg is gone or renamed out of the guard: {seen_targets}"
    )
    assert offenders == [], (
        "these scans analyse macOS/Windows code with no stop condition: " + "; ".join(offenders)
    )


def test_the_path_gated_target_scan_allowlist_is_narrow():
    """Each allowed target scan stays Linux-hosted, carries one shipped target, and runs
    only when the diff touches Rust.

    An entry in ``_PATH_GATED_TARGET_SCAN_ALLOWLIST`` excuses a target scan from the stop
    condition; it must never excuse a non-Linux runner or a third target. The gate is pinned
    for the opposite reason: a target scan that starts on every pull request again is a
    change to what each PR pays for, and it has to be made on purpose rather than by a
    reconcile.
    """
    assert _PATH_GATED_TARGET_SCAN_ALLOWLIST, (
        "allowlist emptied; the generic stopped check applies again, so drop this test"
    )
    jobs = {(filename, name): job for filename, name, job in _repo_wide_jobs()}
    shipped = {"x86_64-pc-windows-msvc", "aarch64-apple-darwin"}
    callee = (_load("codeql-scan.yml").get("jobs") or {}).get("analyze") or {}
    for filename, name in sorted(_PATH_GATED_TARGET_SCAN_ALLOWLIST):
        job = jobs.get((filename, name))
        assert job is not None, f"allowlisted job {filename}:{name} no longer exists; drop the entry"
        assert not _job_runs_non_linux(job), (
            f"{filename}:{name} now selects a non-Linux runner ({_runs_on(job)}); "
            "the runner guard applies to it"
        )
        assert str(job.get("uses") or "").endswith("codeql-scan.yml"), (
            f"{filename}:{name} no longer calls codeql-scan.yml: {job.get('uses')!r}"
        )
        assert "ubuntu" in _runs_on(callee), (
            f"codeql-scan.yml no longer runs on a Linux runner: {_runs_on(callee)!r}"
        )
        condition = _normalised_condition(job)
        assert "needs.detect.outputs.rust=='true'" in condition, (
            f"{filename}:{name} lost its rust-lane gate; every pull request would run it: "
            f"{_condition(job)!r}"
        )
        assert "inputs.canaries" in condition, (
            f"{filename}:{name} skips a canary run, so the canaries stop covering it"
        )
        assert "github.event_name!='push'" in condition, (
            f"{filename}:{name} runs the shipped-target scan on a push to main again; those "
            "legs are off on push, and the weekly schedule keeps their categories current"
        )
        target = str((job.get("with") or {}).get("rust-target") or "").lower()
        assert target in shipped, f"{filename}:{name} target changed: {target!r}"


#: The lane that decides each CodeQL configuration, as codeql.yml wires it.
_SCAN_GATES = {
    "analyze-actions": "actions",
    "analyze-javascript": "javascript",
    "analyze-python": "python",
    "analyze-cpp": "cpp",
    "analyze-csharp": "csharp",
    "analyze-rust": "rust",
    "analyze-rust-windows": "rust",
    "analyze-rust-macos": "rust",
}

#: The classifier lane behind each of those detect outputs (codeql.yml's detect job).
_OUTPUT_LANES = {
    "actions": "workflows",
    "javascript": "javascript",
    "python": "python_prod",
    "cpp": "cpp",
    "csharp": "csharp",
    "rust": "rust",
}

_classifier_spec = importlib.util.spec_from_file_location(
    "classify_changes_for_codeql", ROOT / "scripts" / "ci" / "classify_changes.py"
)
if _classifier_spec is None or _classifier_spec.loader is None:
    raise RuntimeError("cannot load scripts/ci/classify_changes.py")
_classifier = importlib.util.module_from_spec(_classifier_spec)
_classifier_spec.loader.exec_module(_classifier)
classify = _classifier.classify


def test_every_codeql_scan_is_gated_on_the_paths_its_language_lives_in():
    """A scan job runs only when the diff touches its language, and the gate names the
    output that language's lane feeds.

    All eight configurations stay in the workflow; what changes is the trigger. A scan that
    is ungated runs on every pull request again, which is the queue cost this replaced.
    """
    jobs = (_load("codeql.yml").get("jobs") or {})
    offenders = []
    for job_name, output in _SCAN_GATES.items():
        job = jobs.get(job_name)
        if not job:
            offenders.append(f"{job_name} is gone")
            continue
        condition = _normalised_condition(job)
        if f"needs.detect.outputs.{output}=='true'" not in condition:
            offenders.append(
                f"{job_name} is not gated on needs.detect.outputs.{output}: {_condition(job)!r}"
            )
        if "inputs.canaries" not in condition:
            offenders.append(f"{job_name} skips a canary run, so the canaries stop covering it")
        if not str(job.get("uses") or "").endswith("codeql-scan.yml"):
            offenders.append(f"{job_name} does not call codeql-scan.yml")
    assert offenders == [], "; ".join(offenders)
    detect_outputs = (jobs.get("detect") or {}).get("outputs") or {}
    assert set(detect_outputs) == set(_OUTPUT_LANES) | {"scan_any", "known"}, detect_outputs


def test_every_scan_call_passes_the_canaries_flag_as_a_boolean():
    """`codeql-scan.yml` takes `canaries` as a boolean, and a pull request has no
    `inputs.canaries` at all: the bare expression evaluates to '' and Actions rejects the
    call ("Unexpected value ''"), which failed every analyze job in run 50476418421 while
    detect itself succeeded. The call must evaluate to a real boolean on every event.
    """
    jobs = (_load("codeql.yml").get("jobs") or {})
    offenders = []
    for job_name, job in jobs.items():
        if not str(job.get("uses") or "").endswith("codeql-scan.yml"):
            continue
        value = str((job.get("with") or {}).get("canaries", "")).strip()
        if re.fullmatch(r"\$\{\{\s*inputs\.canaries\s*==\s*true\s*\}\}", value) is None:
            offenders.append(f"{job_name} passes canaries={value!r}")
    assert offenders == [], offenders


def test_the_codeql_gates_follow_the_classifier():
    """The gates are only worth what the classifier says about a diff: a docs-only pull
    request turns every one of them off, and each language turns on only its own."""
    docs = classify(["README.md", "docs/guide.md"])
    assert not any(docs[lane] for lane in _OUTPUT_LANES.values()), docs

    rust = classify(["apps/bootstrap-installer/src-tauri/src/lib.rs"])
    assert rust["rust"], rust
    assert not any(rust[lane] for lane in ("cpp", "csharp", "python_prod", "javascript")), rust

    js = classify(["apps/desktop/src/app.tsx"])
    assert js["javascript"], js
    assert not any(js[lane] for lane in ("rust", "cpp", "csharp", "python_prod")), js

    cpp = classify(["apps/desktop/electron/native/hud-modifier-monitor-x11.c"])
    assert cpp["cpp"], cpp
    assert not any(cpp[lane] for lane in ("csharp", "rust", "python_prod")), cpp

    csharp = classify(["apps/desktop/electron/native/hud-modifier-gesture.cs"])
    assert csharp["csharp"], csharp
    assert not csharp["cpp"], csharp


def _gate(name: str) -> str:
    return _condition((_load("codeql.yml").get("jobs") or {})[name])


def _detect_ctx(result: str = "success", known: str = "true", lanes: dict[str, str] | None = None,
                canaries: bool = False) -> dict:
    """The context a scan job's ``if:`` is evaluated in, as the Actions runner sees it."""
    outputs = dict(lanes or {})
    outputs["known"] = known
    return {
        "needs": {"detect": {"result": result, "outputs": outputs}},
        "inputs": {"canaries": canaries},
        "__status__": {"cancelled": False},
    }


def _lanes_ctx(lanes: dict[str, bool]) -> dict[str, str]:
    return {output: ("true" if lanes[lane] else "false") for output, lane in _OUTPUT_LANES.items()}


@pytest.mark.parametrize("result,known", [
    ("failure", ""),
    ("failure", "false"),
    ("success", ""),
    ("success", "false"),
])
def test_a_detect_job_that_fails_or_does_not_know_runs_every_scan(result, known):
    """Fail open (A, B): a detect job that failed, or that reported it could not read the
    diff (compare API failed, or the list reached its 300-file cap), must run every
    configuration. Reading "unknown" as "this PR touches nothing" would drop the scan
    silently, which is the one failure this gate must not have."""
    ctx = _detect_ctx(result=result, known=known, lanes={})
    for name in _SCAN_GATES:
        assert gha.condition(_gate(name), ctx), f"{name} skipped with detect {result}/{known!r}"


def test_a_detect_job_that_names_no_language_skips_every_scan():
    """The other side of the same gate: a successful detect that knows the diff and reports
    no language is the only case that runs no scan at all (F)."""
    ctx = _detect_ctx(lanes=_lanes_ctx(classify(["README.md", "docs/guide.md"])))
    for name in _SCAN_GATES:
        assert not gha.condition(_gate(name), ctx), f"{name} ran for a docs-only diff"


@pytest.mark.parametrize("files,expected", [
    (["apps/desktop/src/app.tsx"], {"analyze-javascript"}),
    (["apps/bootstrap-installer/src-tauri/src/lib.rs"],
     {"analyze-rust", "analyze-rust-windows", "analyze-rust-macos"}),
    (["apps/desktop/electron/native/hud-modifier-monitor-x11.c"], {"analyze-cpp"}),
    (["apps/desktop/electron/native/hud-modifier-gesture.cs"], {"analyze-csharp"}),
    (["gateway/run.py"], {"analyze-python"}),
    # Only the ``actions`` configuration reads workflow YAML: classify_changes.py's module
    # docstring gives ``workflows`` as "anything under .github/", which the CodeQL ``actions``
    # configuration reads. Failing open on every scan belongs to a detect that failed or could
    # not read the diff, which test_a_detect_job_that_fails_or_does_not_know_runs_every_scan pins.
    ([".github/workflows/ci.yaml"], {"analyze-actions"}),
])
def test_a_known_diff_scans_exactly_the_languages_it_touches(files, expected):
    """Each language's gate follows the classifier for that diff (C, D, E, F)."""
    ctx = _detect_ctx(lanes=_lanes_ctx(classify(files)))
    ran = {name for name in _SCAN_GATES if gha.condition(_gate(name), ctx)}
    assert ran == expected, f"{files}: {sorted(ran)}"


def test_a_canary_run_ignores_the_diff():
    """G: the canary run tests the setup, not the change, so every configuration scans."""
    ctx = _detect_ctx(lanes=_lanes_ctx(classify(["README.md"])), canaries=True)
    for name in _SCAN_GATES:
        assert gha.condition(_gate(name), ctx), f"{name} skipped on a canary run"


def test_a_change_to_the_codeql_setup_still_runs_the_canaries():
    """G: the canary workflow is triggered by the paths it tests, including the new scan body."""
    paths = ((_on(_load("codeql-canaries.yml")).get("pull_request") or {}).get("paths") or [])
    for expected in (".github/workflows/codeql.yml", ".github/workflows/codeql-scan.yml"):
        assert expected in paths, f"codeql-canaries.yml no longer triggers on {expected}: {paths}"


def test_push_and_dispatch_are_never_filtered():
    """H: only a pull request computes a diff. Every other event leaves the list empty, which
    the classifier reads as fail-open, so a push to main and a dispatch scan everything."""
    action = (ROOT / ".github" / "actions" / "detect-changes" / "action.yml").read_text(encoding="utf-8")
    assert 'if [ "$EVENT_NAME" = "pull_request" ]' in action, (
        "the composite action now computes a diff on another event; a push or dispatch would "
        "be filtered instead of scanning everything"
    )
    lanes = classify([])
    # ``ci_config`` gates no work of its own: it is the flag that makes the six slices skip, and
    # an empty diff has to run the slices, so classify() sets it False on purpose (its
    # "Fail open on an empty diff" block). Every lane that does gate work stays on.
    off = sorted(lane for lane, on in lanes.items() if not on and lane != "ci_config")
    assert off == [], f"an empty diff no longer fails open: {off}"


def test_renamed_deleted_and_new_sources_pick_their_language():
    """C, D, E: the compare API reports a rename as ``new<TAB>old`` and a deletion as the
    removed path. Both names count, and a new file counts by extension, so a language is
    never missed because its file moved, went away, or just appeared."""
    for language, new, old in (
        ("rust", "apps/bootstrap-installer/src-tauri/src/new.rs", "apps/bootstrap-installer/src-tauri/src/old.rs"),
        ("cpp", "apps/desktop/electron/native/new.c", "apps/desktop/electron/native/old.c"),
        ("csharp", "apps/desktop/electron/native/new.cs", "apps/desktop/electron/native/old.cs"),
    ):
        renamed = _classifier.changed_paths([f"{new}\t{old}"])
        assert {new, old} <= set(renamed), renamed
        assert classify(renamed)[language], f"a rename of {new} lost the {language} lane"
        assert classify([old])[language], f"deleting {old} lost the {language} lane"
        assert classify([new])[language], f"adding {new} lost the {language} lane"


def _run_main(monkeypatch, capsys, stdin: str) -> str:
    monkeypatch.setattr(_classifier, "pull_request_changed_files", list)
    monkeypatch.setattr(sys, "stdin", io.StringIO(stdin))
    monkeypatch.delenv("GITHUB_OUTPUT", raising=False)
    assert _classifier.main() == 0
    return capsys.readouterr().out


def test_the_compare_file_cap_fails_open(monkeypatch, capsys):
    """B: GitHub's compare API returns at most 300 files. A list at the cap may be cut
    short, and the one Rust file could be past it, so the classifier reports the list as
    unknown and turns every lane on."""
    paths = [f"docs/page{i}.md" for i in range(299)] + ["apps/bootstrap-installer/src-tauri/src/lib.rs"]
    out = _run_main(monkeypatch, capsys, "\n".join(paths) + "\n")
    assert "changed_files_known=false" in out, out
    assert "rust=true" in out and "python=true" in out and "frontend=true" in out, out
    assert classify(_classifier.changed_paths(paths)) == classify([]), (
        "a capped list must classify exactly like an unknown one"
    )


def test_a_complete_list_is_reported_as_known(monkeypatch, capsys):
    """The complement: under the cap, the answer is known and only the touched language is
    on, so the fail-open above does not fire for ordinary PRs."""
    paths = [f"docs/page{i}.md" for i in range(290)] + ["apps/desktop/src/app.tsx"]
    out = _run_main(monkeypatch, capsys, "\n".join(paths) + "\n")
    assert "changed_files_known=true" in out, out
    assert "javascript=true" in out, out
    assert "rust=false" in out and "cpp=false" in out and "csharp=false" in out, out


def test_every_declaring_workflow_defaults_the_switch_off_repo_wide():
    """The switch is off everywhere it is declared, including workflows outside the ci lanes."""
    declaring = [
        filename
        for filename in _all_workflow_files()
        if SWITCH in _workflow_call_inputs(_load(filename))
    ]
    assert declaring, f"no workflow declares the {SWITCH} input"
    for filename in declaring:
        spec = _workflow_call_inputs(_load(filename))[SWITCH] or {}
        assert str(spec.get("type")) == "boolean", (filename, spec)
        assert _literal_bool(spec.get("default")) == "false", (filename, spec)
        # A manual dispatch declares the switch too, and nothing else guards that declaration:
        # flipping its default to true would start the foreign-target scans on every manual run.
        dispatch = ((_on(_load(filename)).get("workflow_dispatch") or {}).get("inputs") or {})
        if SWITCH in dispatch:
            dispatch_spec = dispatch[SWITCH] or {}
            assert str(dispatch_spec.get("type")) == "boolean", (filename, "workflow_dispatch", dispatch_spec)
            assert _literal_bool(dispatch_spec.get("default")) == "false", (filename, "workflow_dispatch", dispatch_spec)

    # Repo-wide, not only the ci lanes: a caller outside ci.yaml (codeql-canaries.yml, a
    # release lane) must not switch the legs back on either.
    offenders = []
    declaring_set = set(declaring)
    for filename in _all_workflow_files():
        for name, job in (_load(filename).get("jobs") or {}).items():
            job = job or {}
            if _uses_target(job) not in declaring_set:
                continue
            with_block = job.get("with") or {}
            if SWITCH in with_block and _literal_bool(with_block[SWITCH]) != "false":
                offenders.append(f"{filename}:{name} passes {SWITCH}={with_block[SWITCH]!r} to {_uses_target(job)}")
    assert offenders == [], (
        f"a caller outside the ci lanes passes the {SWITCH} switch true: " + "; ".join(offenders)
    )
