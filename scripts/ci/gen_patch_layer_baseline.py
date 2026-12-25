#!/usr/bin/env python3
"""Regenerate ``scripts/ci/patch_layer_baseline.json`` from a local clone.

The baseline records the fork's patch layer against one upstream commit: every
path whose content differs from that commit, and the upstream blob each one
differs from. ``tests/ci/test_patch_layer_baseline.py`` turns that into two
tripwires:

* a patch-layer file that disappears from the tree (a tree swap to upstream), and
* a patch-layer file that comes back as upstream's own content (the same loss,
  but the file still exists, so the first tripwire cannot see it).

``scripts/ci/fork_owned_paths.json`` guards the 30 files that were dropped that
way at least once. This baseline guards all of them: the manifest is a subset,
and the tripwire is the whole patch layer.

Run it in a clone that has the upstream commit in its object database::

    git fetch upstream main
    python3 scripts/ci/gen_patch_layer_baseline.py \\
        --upstream <upstream-sha> --head origin/main

Re-record whenever the fork takes a new upstream merge. The test compares
against the base recorded here, so a base the fork has since merged past turns
every upstream file the fork then edits into a false alarm, and a base newer
than the merge hides the files that were dropped by it.
"""

from __future__ import annotations

import argparse
import json
import subprocess
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
# Every git call below reads the local object store; a child that never answers must not hang the
# generator, so each one carries an explicit timeout (code-health HX006).
GIT_TIMEOUT = 120
DEFAULT_OUT = ROOT / "scripts" / "ci" / "patch_layer_baseline.json"


def git(*args: str) -> str:
    return subprocess.run(
        ("git", *args),
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=True,
        timeout=GIT_TIMEOUT,
    ).stdout


def upstream_blob(upstream: str, path: str) -> str | None:
    """The blob SHA this path has in the upstream commit, or None when upstream has no such file."""
    result = subprocess.run(
        ("git", "rev-parse", "--verify", "--quiet", f"{upstream}:{path}"),
        cwd=ROOT,
        capture_output=True,
        text=True,
        encoding="utf-8",
        errors="replace",
        check=False,
        timeout=GIT_TIMEOUT,
    )
    if result.returncode != 0:
        return None
    return result.stdout.strip() or None


def build(upstream: str, head: str) -> dict:
    upstream = git("rev-parse", "--verify", f"{upstream}^{{commit}}").strip()
    head = git("rev-parse", "--verify", f"{head}^{{commit}}").strip()
    # --diff-filter=d drops deletions: a path upstream had and the fork removed is not a file the
    # tripwire can look for in the tree. It is upstream's absence to restore, not ours to keep.
    listed = git("diff", "--name-only", "--diff-filter=d", upstream, head).splitlines()
    paths = {path: upstream_blob(upstream, path) for path in sorted(p for p in listed if p.strip())}
    return {
        "note": (
            "The fork's patch layer: every path whose content differs from upstream_base. A tree "
            "swap to upstream/main deletes these or restores upstream's own content; both are "
            "failures unless the path is listed in allowed_returns with a reason."
        ),
        "upstream_base": upstream,
        "upstream_base_subject": git("log", "-1", "--format=%s", upstream).strip(),
        "head": head,
        "counts": {
            "paths": len(paths),
            "modified_upstream_files": sum(1 for blob in paths.values() if blob),
            "files_upstream_does_not_have": sum(1 for blob in paths.values() if not blob),
        },
        "allowed_returns": {},
        "paths": paths,
    }


def main(argv: list[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--upstream", required=True, help="upstream commit the layer is measured against")
    parser.add_argument("--head", default="HEAD", help="fork commit to measure (default: HEAD)")
    parser.add_argument("--out", default=str(DEFAULT_OUT), help=f"output path (default: {DEFAULT_OUT})")
    args = parser.parse_args(argv)

    baseline = build(args.upstream, args.head)
    Path(args.out).write_text(json.dumps(baseline, indent=2, sort_keys=False) + "\n", encoding="utf-8")
    counts = baseline["counts"]
    print(
        f"{args.out}: {counts['paths']} paths against {baseline['upstream_base'][:12]} "
        f"({counts['modified_upstream_files']} upstream files, {counts['files_upstream_does_not_have']} fork-only)"
    )
    return 0


if __name__ == "__main__":
    sys.exit(main())
