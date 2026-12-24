"""osv-scanner.yml's push filter covers exactly the lockfiles the scan reads.

The workflow holds the same list twice: ``scan-args`` names the lockfiles the scan reads,
and the ``push`` ``paths:`` decides which merges re-run it. Nothing tied the two together,
so a sixth ``--lockfile=`` line, or a rename, could leave a scanned lockfile outside the
filter - the scan would quietly stop re-running for the file it exists to watch - or the
filter watching a path the scan no longer reads.

The weekly schedule is the other half of the design: the push filter only catches a change
to a pinned dependency, and a CVE published after the last merge is caught there.
"""

from pathlib import Path

from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[2]
WORKFLOW = ".github/workflows/osv-scanner.yml"
# The scan reads these through ``--lockfile=``; the filter also lists the manifest that
# resolves ``uv.lock`` and the workflow file itself, which are not lockfiles.
NOT_A_LOCKFILE = {"pyproject.toml", WORKFLOW}


def _workflow():
    return YAML(typ="base").load((ROOT / WORKFLOW).read_text(encoding="utf-8"))


def _scanned_lockfiles() -> set[str]:
    scan_args = _workflow()["jobs"]["scan"]["with"]["scan-args"]
    return {line.split("=", 1)[1].strip() for line in scan_args.splitlines()
            if line.strip().startswith("--lockfile=")}


def _push_paths() -> set[str]:
    return set(_workflow()["on"]["push"]["paths"])


def test_every_scanned_lockfile_is_in_the_push_filter():
    missing = _scanned_lockfiles() - _push_paths()
    assert not missing, f"scanned but no merge re-runs the scan for: {sorted(missing)}"


def test_every_lockfile_in_the_push_filter_is_scanned():
    watched = {path for path in _push_paths() if path not in NOT_A_LOCKFILE}
    unscanned = watched - _scanned_lockfiles()
    assert not unscanned, f"the filter watches lockfiles the scan does not read: {sorted(unscanned)}"


def test_the_manifest_that_resolves_uv_lock_is_in_the_filter():
    """``uv.lock`` is resolved from ``pyproject.toml``, so a manifest edit can move the lock."""
    assert "pyproject.toml" in _push_paths()


def test_the_workflow_file_itself_is_in_the_filter():
    """A change to the scan's own arguments must re-run it."""
    assert WORKFLOW in _push_paths()


def test_the_weekly_schedule_survives_the_narrowed_push_filter():
    """The push filter only catches a changed dependency; the schedule catches a new CVE."""
    triggers = _workflow()["on"]
    assert triggers["push"]["branches"] == ["main"]
    assert any(job.get("cron") for job in triggers["schedule"])
    assert "workflow_dispatch" in triggers
