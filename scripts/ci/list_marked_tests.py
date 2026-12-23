#!/usr/bin/env python3
"""List the test files that carry a pytest marker.

Used by the timing lane of ``.github/workflows/tests.yml`` to scope which files
it imports and runs, the same way ``list_os_marked_tests.py`` scopes the OS
lanes. ``-m <marker>`` stays the authoritative selector; this script only
decides which files reach the runner.

The list is derived at run time instead of committed: a committed list needs a
test that reads every ``tests/**/*.py`` to prove it still matches the markers,
and this repo does not let tests read source text. Deriving it here keeps the
marker as the single source of truth - a marked test cannot fall out of the
lane, and an unmarked file cannot sit in it.

A file matches when a test function carries the marker as a decorator, or when
the module's ``pytestmark`` applies it. Both ``pytest.mark.<marker>`` and
``mark.<marker>`` spellings count, called or bare, because both are what pytest
itself honours.

Usage:
    python scripts/ci/list_marked_tests.py <marker> [tests_root]

Prints one path per line (POSIX separators, repo-relative), sorted. Exits
non-zero when no file matches, so a renamed marker cannot report a green lane
that ran nothing.
"""

from __future__ import annotations

import ast
import sys
from pathlib import Path


def _is_marker(node: ast.expr, marker: str) -> bool:
    """``pytest.mark.<marker>`` / ``mark.<marker>``, called or not."""
    if isinstance(node, ast.Call):
        node = node.func
    if not (isinstance(node, ast.Attribute) and node.attr == marker):
        return False
    owner = node.value
    if isinstance(owner, ast.Name):
        return owner.id == "mark"
    return (
        isinstance(owner, ast.Attribute) and owner.attr == "mark"
        and isinstance(owner.value, ast.Name) and owner.value.id == "pytest"
    )


def _applies_marker(value: ast.expr, marker: str) -> bool:
    """A ``pytestmark`` value that applies the marker unconditionally."""
    if _is_marker(value, marker):
        return True
    if isinstance(value, (ast.List, ast.Tuple)):
        return any(_is_marker(item, marker) for item in value.elts)
    return False


def carries_marker(text: str, marker: str) -> bool:
    """True when the module marks a test with *marker*, or marks the module itself.

    A file that does not parse is decided on its text instead: the marker's own
    spelling is enough to keep it in the lane, and its pytest run reports the
    syntax error. Dropping it silently is the failure this list exists to avoid.
    """
    try:
        tree = ast.parse(text)
    except SyntaxError:
        return f"@pytest.mark.{marker}" in text or f"pytestmark = pytest.mark.{marker}" in text
    for node in ast.walk(tree):
        if isinstance(node, (ast.FunctionDef, ast.AsyncFunctionDef)):
            if any(_is_marker(decorator, marker) for decorator in node.decorator_list):
                return True
        elif isinstance(node, ast.Assign):
            targets = node.targets
            if any(isinstance(target, ast.Name) and target.id == "pytestmark" for target in targets):
                if _applies_marker(node.value, marker):
                    return True
    return False


def marked_files(marker: str, tests_root: Path) -> list[str]:
    root = tests_root.resolve().parent
    found = []
    for path in sorted(tests_root.resolve().rglob("*.py")):
        if carries_marker(path.read_text(encoding="utf-8-sig", errors="ignore"), marker):
            found.append(path.relative_to(root).as_posix())
    return found


def main(argv: list[str]) -> int:
    if not 2 <= len(argv) <= 3:
        print(__doc__, file=sys.stderr)
        return 2
    marker = argv[1]
    tests_root = Path(argv[2]) if len(argv) == 3 else Path("tests")
    if not tests_root.is_dir():
        print(f"no tests root at {tests_root}", file=sys.stderr)
        return 2
    files = marked_files(marker, tests_root)
    if not files:
        print(f"no test file carries the {marker} marker", file=sys.stderr)
        return 1
    print("\n".join(files))
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
