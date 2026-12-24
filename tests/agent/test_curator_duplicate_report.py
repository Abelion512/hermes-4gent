"""S06: the curator's read-only duplicate scan reports near-identical skills.

Invariants under test: the scan is pure — it never calls ``skill_manage``, never
writes the skill tree and never archives — and its output is a recommendation
for a human. A shared topic is not a duplicate, so unrelated skills must stay
silent and a near-copy must appear with an explicit "no action".
"""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import pytest


@pytest.fixture
def curator_env(tmp_path, monkeypatch):
    home = tmp_path / ".hermes"
    (home / "skills").mkdir(parents=True)
    monkeypatch.setenv("HERMES_HOME", str(home))
    monkeypatch.setattr(Path, "home", lambda: tmp_path)

    import importlib
    from agent import curator
    importlib.reload(curator)
    from tools import skill_usage
    importlib.reload(skill_usage)
    yield {"home": home, "curator": curator, "usage": skill_usage}


def _write_skill(skills_dir: Path, name: str, body: str) -> None:
    d = skills_dir / name
    d.mkdir(parents=True, exist_ok=True)
    (d / "SKILL.md").write_text(
        f"---\nname: {name}\ndescription: Synthetic test skill.\n---\n\n{body}\n", encoding="utf-8",
    )


def _opt_in(usage, name: str) -> None:
    usage.mark_agent_created(name)


def _tree_digest(skills_dir: Path) -> dict[str, str]:
    return {str(p.relative_to(skills_dir)): hashlib.sha256(p.read_bytes()).hexdigest()
            for p in sorted(skills_dir.rglob("*")) if p.is_file()}


def test_near_identical_skill_is_reported_as_review_only(curator_env):
    """One differing line is still a near-copy; the pair is reported, nothing is acted on."""
    skills = curator_env["home"] / "skills"
    body = ("## Procedure\n\nRun the backup job nightly. Verify the manifest before restore. "
            "Keep the last three copies.\n")
    _write_skill(skills, "backup-nightly", body)
    _write_skill(skills, "backup-nightly-v2", body.replace("Keep the last three copies.", "Keep the last five copies."))
    _opt_in(curator_env["usage"], "backup-nightly")
    _opt_in(curator_env["usage"], "backup-nightly-v2")

    pairs = curator_env["curator"].find_possible_duplicates()

    assert len(pairs) == 1
    pair = pairs[0]
    assert {pair["skill_a"], pair["skill_b"]} == {"backup-nightly", "backup-nightly-v2"}
    assert pair["similarity"] >= 0.9
    assert pair["reason"] == "similar body"
    assert pair["action"] == "none — review only"


def test_unrelated_skills_are_not_flagged(curator_env):
    skills = curator_env["home"] / "skills"
    _write_skill(skills, "backup-nightly", "## Procedure\n\nRun the backup job nightly. Verify the manifest.\n")
    _write_skill(skills, "water-cycle", "## Explanation\n\nEvaporation lifts water into the atmosphere; "
                                      "condensation forms clouds; precipitation returns it.\n")
    _opt_in(curator_env["usage"], "backup-nightly")
    _opt_in(curator_env["usage"], "water-cycle")

    assert curator_env["curator"].find_possible_duplicates() == []


def test_scan_does_not_modify_the_skill_tree(curator_env):
    """Read-only: the digest of every file under skills/ is unchanged after the scan."""
    skills = curator_env["home"] / "skills"
    body = "## Steps\n\n1. Prepare the input.\n2. Run the check.\n3. Record the result.\n"
    _write_skill(skills, "alpha", body)
    _write_skill(skills, "alpha-copy", body.replace("3. Record the result.", "3. Log the result."))
    _opt_in(curator_env["usage"], "alpha")
    _opt_in(curator_env["usage"], "alpha-copy")
    before = _tree_digest(skills)

    curator_env["curator"].find_possible_duplicates()

    assert _tree_digest(skills) == before


def test_shared_headings_with_different_bodies_are_flagged(curator_env):
    """Same outline, different prose: reported as overlapping headings, not a body copy."""
    skills = curator_env["home"] / "skills"
    headings = "## Inputs\n\n## Process\n\n## Output\n\n"
    _write_skill(skills, "sync-a", headings
                 + "\nGather the ledger export from the nightly job and validate its checksum.\n\n"
                   "Recompile the service against the pinned toolchain.\n\n"
                   "Publish the container image to the internal registry.\n")
    _write_skill(skills, "sync-b", headings
                 + "\nCollect the usage metrics from the collector endpoint and normalize them.\n\n"
                   "Rebuild the worker with the newer runtime and restart it.\n\n"
                   "Upload the build artifact to the release bucket.\n")
    _opt_in(curator_env["usage"], "sync-a")
    _opt_in(curator_env["usage"], "sync-b")

    pairs = curator_env["curator"].find_possible_duplicates()

    assert len(pairs) == 1
    pair = pairs[0]
    assert pair["reason"] == "overlapping headings"
    assert pair["heading_overlap"] == 1.0
    assert pair["action"] == "none — review only"


def test_cli_status_duplicates_flag_reports_pairs(curator_env, capsys):
    """The `--duplicates` flag surfaces the same read-only pairs through the CLI."""
    from hermes_cli import curator as cli

    skills = curator_env["home"] / "skills"
    body = "## Steps\n\n1. Open the door.\n2. Check the latch.\n3. Close it.\n"
    _write_skill(skills, "door-a", body)
    _write_skill(skills, "door-b", body.replace("3. Close it.", "3. Shut it."))
    _opt_in(curator_env["usage"], "door-a")
    _opt_in(curator_env["usage"], "door-b")

    assert cli.cli_main(["status", "--duplicates"]) == 0
    out = capsys.readouterr().out
    assert "possible duplicates" in out
    assert "door-a" in out and "door-b" in out
    assert "no action taken" in out


def test_run_report_carries_the_duplicate_section(curator_env):
    """The per-run report exposes the pairs in run.json and REPORT.md, with no action implied."""
    from datetime import datetime, timezone, UTC

    skills = curator_env["home"] / "skills"
    body = "## Steps\n\n1. Open the door.\n2. Check the latch.\n3. Close it.\n"
    _write_skill(skills, "door-a", body)
    _write_skill(skills, "door-b", body.replace("3. Close it.", "3. Shut it."))
    _opt_in(curator_env["usage"], "door-a")
    _opt_in(curator_env["usage"], "door-b")

    run_dir = curator_env["curator"]._write_run_report(
        started_at=datetime.now(UTC),
        elapsed_seconds=1.5,
        auto_counts={"checked": 2, "marked_stale": 0, "archived": 0, "reactivated": 0},
        auto_summary="nothing to do",
        before_report=[],
        before_names=set(),
        after_report=[],
        llm_meta={"final": "", "summary": "", "model": "", "provider": "", "tool_calls": [], "error": None},
    )
    assert run_dir is not None

    run = json.loads((run_dir / "run.json").read_text(encoding="utf-8"))
    assert len(run["possible_duplicates"]) == 1
    assert run["possible_duplicates"][0]["action"] == "none — review only"

    report_md = (run_dir / "REPORT.md").read_text(encoding="utf-8")
    assert "Possible duplicates (review only)" in report_md
    assert "No action was taken" in report_md