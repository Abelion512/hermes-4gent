"""Redaction and leak checks for fixtures and recorded transcripts.

Usage:
    python -m evals.real_record_regression.redact --check PATH [PATH ...]
    python -m evals.real_record_regression.redact --write SRC DST

``--check`` exits 2 when a secret-like pattern is found (fail closed, no
auto-downgrade). ``--write`` rewrites a file with placeholders. Patterns cover
home/absolute paths, e-mail addresses, private IPs, provider-style API keys and
JWTs. Detection is regex-based: it catches the common shapes, not every possible
secret — human review is still required before anything is published.
"""

from __future__ import annotations

import argparse
import json
import re
import sys
from pathlib import Path
from typing import Iterable, Sequence

PATTERNS: tuple[tuple[str, re.Pattern[str]], ...] = (
    ("jwt", re.compile(r"\beyJ[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}\.[A-Za-z0-9_-]{8,}")),
    ("api_key", re.compile(r"\b(?:sk|rk|pk)-[A-Za-z0-9_-]{16,}\b")),
    ("github_token", re.compile(r"\bghp_[A-Za-z0-9]{20,}\b")),
    ("slack_token", re.compile(r"\bxox[baprs]-[A-Za-z0-9-]{10,}\b")),
    ("email", re.compile(r"\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b")),
    ("private_ip", re.compile(r"\b(?:10\.\d{1,3}\.\d{1,3}\.\d{1,3}|192\.168\.\d{1,3}\.\d{1,3}|172\.(?:1[6-9]|2\d|3[01])\.\d{1,3}\.\d{1,3})\b")),
    ("home_path", re.compile(r"(?<![\w.-])(?:/home/|/Users/)[A-Za-z0-9._-]{1,}")),
    ("absolute_path", re.compile(r"(?<![\w.-])/(?:mnt|media|srv|opt)/[A-Za-z0-9._/-]{3,}")),
)

PLACEHOLDERS = {
    "jwt": "[REDACTED:jwt]",
    "api_key": "[REDACTED:api_key]",
    "github_token": "[REDACTED:github_token]",
    "slack_token": "[REDACTED:slack_token]",
    "email": "[REDACTED:email]",
    "private_ip": "[REDACTED:private_ip]",
    "home_path": "[REDACTED:home_path]",
    "absolute_path": "[REDACTED:absolute_path]",
}


def find_secrets(text: str) -> list[str]:
    """Return the pattern names that match (never the matched text)."""
    return [name for name, pattern in PATTERNS if pattern.search(text)]


def redact_text(text: str) -> str:
    for name, pattern in PATTERNS:
        text = pattern.sub(PLACEHOLDERS[name], text)
    return text


def _iter_files(paths: Iterable[Path]) -> Iterable[Path]:
    for path in paths:
        if path.is_dir():
            yield from (p for p in sorted(path.rglob("*")) if p.is_file())
        elif path.is_file():
            yield path


def check_paths(paths: Sequence[Path]) -> list[str]:
    """Return "file: pattern" lines for every hit; never prints the secret."""
    findings: list[str] = []
    for path in _iter_files(paths):
        try:
            text = path.read_text(encoding="utf-8", errors="replace")
        except OSError as exc:
            findings.append(f"{path}: unreadable ({exc.__class__.__name__})")
            continue
        for name in find_secrets(text):
            findings.append(f"{path}: {name}")
    return findings


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("paths", nargs="*", type=Path, help="files or directories to check")
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--check", action="store_true", help="exit 2 when any secret-like pattern is found")
    mode.add_argument("--write", nargs=2, metavar=("SRC", "DST"), help="write a redacted copy")
    args = parser.parse_args(argv)

    if args.write:
        src, dst = args.write
        dst.write_text(redact_text(src.read_text(encoding="utf-8")), encoding="utf-8")
        print(f"redacted: {src} -> {dst}")
        return 0

    findings = check_paths(args.paths)
    for line in findings:
        print(line)
    if findings:
        print(f"\n{len(findings)} secret-like pattern(s) found; refusing to continue.", file=sys.stderr)
        return 2
    print(f"clean: {len(list(_iter_files(args.paths)))} file(s) checked")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())