"""The wall-clock budget tests run in their own single-worker lane.

The Python shards run 24 test files at once, sized for the 16 vCPU Blacksmith
runner the tree was written on. On the 4 vCPU hosted runner those files dilate
each other, and a test that asserts a wall-clock budget fails on a machine that
is merely shared. The budget itself is evidence, so the fix is not to widen it:
the tests move to a lane that runs one file at a time.

This test keeps that arrangement honest. It fails if the marker stops being
registered, if the shards stop deselecting it (the tests would then run twice,
once under load) or start dropping the default exclusions while doing so, if the
timing lane stops discovering the marked files through the script, stops running
one file at a time, or starts pooling files into shared workers again.

The lane's file list is derived by ``scripts/ci/list_marked_tests.py`` at run
time rather than committed, so there is no list to drift from the markers and
nothing here has to read the suite's source to prove it.
"""

from __future__ import annotations

import importlib.util
import re
from pathlib import Path

import hermes_yaml

ROOT = Path(__file__).resolve().parents[2]
MARKER = "timing"
DECORATOR = f"@pytest.mark.{MARKER}"
DISCOVERY = ROOT / "scripts" / "ci" / "list_marked_tests.py"


def _workflow(name: str) -> dict:
    return hermes_yaml.safe_load((ROOT / ".github" / "workflows" / name).read_text(encoding="utf-8-sig")) or {}


def _discovery_module():
    spec = importlib.util.spec_from_file_location("list_marked_tests", DISCOVERY)
    module = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(module)
    return module


def test_the_marker_is_registered():
    pyproject = (ROOT / "pyproject.toml").read_text(encoding="utf-8-sig")
    block = pyproject.split("[tool.pytest.ini_options]", 1)[1].split("\n[", 1)[0]
    assert re.search(rf'^\s*"{MARKER}: ', block, re.MULTILINE), f"the {MARKER} marker is not registered in pyproject"


def test_the_shards_deselect_the_marker_and_keep_the_default_exclusions():
    """`-m` on the command line replaces pyproject's addopts, so the shards restate them."""
    justfile = (ROOT / "justfile").read_text(encoding="utf-8-sig")
    recipe = justfile.split("\ntest-shards:\n", 1)
    assert len(recipe) == 2, "justfile lost the test-shards recipe"
    command = recipe[1].split("\n\n", 1)[0]
    assert f"not {MARKER}" in command, command
    for exclusion in ("not integration", "not live"):
        assert exclusion in command, f"the shards would now run the excluded suite: {command}"

    jobs = _workflow("tests.yml")["jobs"]
    runs = [str(step.get("run") or "") for step in jobs["test"]["steps"]]
    assert any("just test-shards" in run for run in runs), runs


def test_the_timing_lane_discovers_its_files_and_runs_one_file_at_a_time():
    jobs = _workflow("tests.yml")["jobs"]
    assert "timing" in jobs, "tests.yml lost the timing job"
    job = jobs["timing"]
    assert job["runs-on"] == "ubuntu-24.04"
    steps = [step for step in job["steps"] if step.get("run")]
    command = next((str(step["run"]) for step in steps if "run_tests.sh" in str(step["run"])), "")
    assert f"scripts/ci/list_marked_tests.py {MARKER}" in command, command
    assert "--files-from -" in command, command
    assert "-j 1" in command, command
    assert f"-m {MARKER}" in command, command
    env = {key: value for step in steps for key, value in (step.get("env") or {}).items()}
    assert not env.get("HERMES_TEST_POOLED"), "pooling packs several files into one worker; the lane runs one file at a time"
    assert "--pooled" not in command, command


def test_the_discovery_script_reads_markers_rather_than_names(tmp_path: Path):
    """A marked test is found; an unmarked file, a comment and a near-miss are not."""
    marked = tmp_path / "marked.py"
    marked.write_text("import pytest\n\n@pytest.mark.timing\ndef test_one():\n    pass\n", encoding="utf-8")
    called = tmp_path / "called.py"
    called.write_text("import pytest\n\n@pytest.mark.timing(3)\ndef test_two():\n    pass\n", encoding="utf-8")
    module_marked = tmp_path / "module.py"
    module_marked.write_text("import pytest\n\npytestmark = pytest.mark.timing\n\ndef test_three():\n    pass\n", encoding="utf-8")
    unmarked = tmp_path / "unmarked.py"
    unmarked.write_text("def test_four():\n    pass\n", encoding="utf-8")
    commented = tmp_path / "commented.py"
    commented.write_text(f"# {DECORATOR}\ndef test_five():\n    pass\n", encoding="utf-8")
    near_miss = tmp_path / "near_miss.py"
    near_miss.write_text("import pytest\n\n@pytest.mark.timings\ndef test_six():\n    pass\n", encoding="utf-8")

    broken_marked = tmp_path / "broken_marked.py"
    broken_marked.write_text("import pytest\n\n@pytest.mark.timing\ndef test_seven(:\n", encoding="utf-8")
    broken_plain = tmp_path / "broken_plain.py"
    broken_plain.write_text("def test_eight(:\n", encoding="utf-8")

    carries = _discovery_module().carries_marker
    assert carries(marked.read_text(encoding="utf-8-sig"), MARKER)
    assert carries(called.read_text(encoding="utf-8-sig"), MARKER)
    assert carries(module_marked.read_text(encoding="utf-8-sig"), MARKER)
    for path in (unmarked, commented, near_miss, broken_plain):
        assert not carries(path.read_text(encoding="utf-8-sig"), MARKER), path
    # A file that does not parse keeps its place when it names the marker; its own
    # pytest run reports the syntax error rather than the lane dropping it silently.
    assert carries(broken_marked.read_text(encoding="utf-8-sig"), MARKER)
