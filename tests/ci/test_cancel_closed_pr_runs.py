"""A failed listing call in cancel-closed-pr-runs.yml must fail, not report no runs."""

import os
import stat
import subprocess
from pathlib import Path

from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[2]


def _script():
    workflow = YAML(typ="base").load(
        (ROOT / ".github" / "workflows" / "cancel-closed-pr-runs.yml").read_text(encoding="utf-8")
    )
    return workflow["jobs"]["cancel"]["steps"][0]["run"]


def test_listing_failure_is_reported(tmp_path):
    fake_bin = tmp_path / "bin"
    fake_bin.mkdir()
    gh = fake_bin / "gh"
    gh.write_text("#!/bin/sh\nexit 1\n", encoding="utf-8")
    gh.chmod(gh.stat().st_mode | stat.S_IEXEC)
    env = {
        "PATH": f"{fake_bin}{os.pathsep}{os.environ.get('PATH', '')}",
        "GH_TOKEN": "test",
        "REPO": "owner/repo",
        "HEAD_SHA": "0123456789abcdef0123456789abcdef01234567",
        "PR_NUMBER": "1",
    }
    result = subprocess.run(["bash", "-c", _script()], env=env, capture_output=True, text=True,
                            timeout=30, check=False)
    assert result.returncode == 1, result.stdout + result.stderr
    assert "Could not list queued or running workflow runs" in result.stdout
    assert "No queued or running workflows" not in result.stdout
