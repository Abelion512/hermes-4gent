#!/usr/bin/env python3
"""Print the test files the ``catalog`` CI lane runs (catalog-tests.yml).

Every ``tests/**/test_*.py`` whose source names the plugin or agent catalog or
the contributor email maps, in the suites the shard runner actually runs.
Discovery instead of a list, so a new test that reads ``plugin-catalog/`` joins
the lane without anyone editing CI. Over-selection only costs seconds; a missed
file is a test a catalog-only PR never runs.

The exception is the suites the shard runner excludes (``_SKIP_PARTS`` in
``scripts/run_tests_parallel.py``): they need a real external service and each
has its own workflow. Over-selecting one of those is not cheap — naming the
catalog does not make ``tests/docker/test_webapp_bundle.py`` a catalog test, and
its session fixture builds a Docker image, the 3-7 minute build the lane's
per-file cap kills in fixture setup.
"""

from __future__ import annotations

import re
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
# Mirrors ``_SKIP_PARTS`` in ``scripts/run_tests_parallel.py``: each of those directories is
# run by its own CI job, never by this lane.
_EXCLUDED_SUITES = {"docker", "e2e", "integration"}
PATTERN = re.compile(
    r"(?:plugin|agent)[-_]catalog|load_catalog|get_catalog_dir|contributors[/\"' ,]+emails"
    r"|extract-plugins|fetch-plugin-stars|shared_metrics_catalog"
)


def catalog_test_files(repo: Path = REPO) -> list[str]:
    out = []
    for path in sorted((repo / "tests").rglob("test_*.py")):
        rel = path.relative_to(repo).as_posix()
        if set(path.relative_to(repo).parts) & _EXCLUDED_SUITES:
            continue
        if PATTERN.search(path.read_text(encoding="utf-8-sig", errors="replace")):
            out.append(rel)
    return out


if __name__ == "__main__":
    print("\n".join(catalog_test_files()))
