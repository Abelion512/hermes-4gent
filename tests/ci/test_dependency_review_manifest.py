"""The dependency-review job runs when any manifest the repository uses changes."""

import re
from pathlib import Path

from ruamel.yaml import YAML

ROOT = Path(__file__).resolve().parents[2]


def _manifest_pattern():
    workflow = YAML(typ="base").load(
        (ROOT / ".github" / "workflows" / "dependency-review.yml").read_text(encoding="utf-8")
    )
    script = workflow["jobs"]["dependency-review"]["steps"][0]["run"]
    match = re.search(r"grep -Eq '([^']+)'", script)
    assert match is not None, "manifest detection grep pattern not found"
    return match.group(1)


def test_manifest_detection_includes_npm_lockfiles():
    pattern = _manifest_pattern()
    for changed in (
        "uv.lock",
        "pyproject.toml",
        "pnpm-lock.yaml",
        "package.json",
        "apps/docs/package-lock.json",
        "plugins/platforms/photon/sidecar/package-lock.json",
        "scripts/whatsapp-bridge/package-lock.json",
    ):
        assert re.search(pattern, changed), changed
    for changed in ("docs/README.md", "package-lock.json.bak", "package.json.txt"):
        assert not re.search(pattern, changed), changed
