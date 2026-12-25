#!/usr/bin/env python3
"""Append-only ledger for repeated user corrections.

Storage: one JSON object per line. Entries are never removed or rewritten;
changing a correction's status appends a status event, and ``query`` resolves
the latest status per id. The default is ``./correction-rules.jsonl`` in the
current directory (override with ``--ledger`` or
``CORRECTION_RULE_LEDGER``). It is a local plain-text file: keep it out of
shared memory, and do not put credentials in it.
"""

from __future__ import annotations

import argparse
import hashlib
import json
import os
import re
import sys
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from typing import Any, Iterable

SCHEMA_VERSION = 1
STATUSES = ("proposed", "approved", "rejected")
DEFAULT_LEDGER = "correction-rules.jsonl"
SIMILARITY_THRESHOLD = 0.6

_TOKEN_RE = re.compile(r"[a-z0-9]+(?:'[a-z0-9]+)?")
_ID_RE = re.compile(r"c-(\d+)$")
_STOPWORDS = {
    "a",
    "an",
    "and",
    "avoid",
    "be",
    "do",
    "for",
    "here",
    "in",
    "is",
    "it",
    "my",
    "not",
    "of",
    "on",
    "please",
    "project",
    "repo",
    "that",
    "the",
    "this",
    "to",
    "use",
    "with",
    "don't",
    "dont",
}


def _now() -> str:
    return datetime.now(UTC).isoformat(timespec="seconds")


def _ledger_path(value: str | None) -> Path:
    override = (value or os.environ.get("CORRECTION_RULE_LEDGER") or "").strip()
    return Path(override).expanduser() if override else Path(DEFAULT_LEDGER)


def _tokens(text: str) -> set[str]:
    return {
        token
        for token in _TOKEN_RE.findall((text or "").lower())
        if token not in _STOPWORDS
    }


def _jaccard(first: set[str], second: set[str]) -> float:
    if not first and not second:
        return 1.0
    if not first or not second:
        return 0.0
    return len(first & second) / len(first | second)


def _append(path: Path, event: dict) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    with path.open("a", encoding="utf-8") as handle:
        handle.write(
            json.dumps(event, ensure_ascii=False, separators=(",", ":")) + "\n"
        )


def load_events(path: str | Path) -> list[dict]:
    """Read every JSONL line without modifying the file."""
    ledger = Path(path)
    if not ledger.exists():
        return []
    events: list[dict] = []
    for lineno, line in enumerate(ledger.read_text(encoding="utf-8").splitlines(), 1):
        line = line.strip()
        if not line:
            continue
        try:
            event = json.loads(line)
        except json.JSONDecodeError as exc:
            raise ValueError(f"{ledger}:{lineno}: invalid JSON: {exc}") from exc
        if not isinstance(event, dict):
            raise ValueError(f"{ledger}:{lineno}: each line must be a JSON object")
        events.append(event)
    return events


def resolve_records(events: Iterable[dict]) -> list[dict]:
    """Return corrections with the latest status applied (proposed by default)."""
    corrections: dict[str, dict] = {}
    statuses: dict[str, dict] = {}
    for event in events:
        if event.get("type") == "correction" and isinstance(event.get("id"), str):
            corrections[event["id"]] = event
        elif event.get("type") == "status" and event.get("id") in corrections:
            statuses[event["id"]] = event
    resolved: list[dict] = []
    for entry_id, correction in corrections.items():
        status_event = statuses.get(entry_id)
        resolved.append(
            {
                "id": entry_id,
                "class": correction.get("class"),
                "text": correction.get("text"),
                "rule": correction.get("rule"),
                "note": correction.get("note"),
                "status": (status_event or {}).get("status", "proposed"),
                "created_ts": correction.get("ts"),
                "updated_ts": (status_event or {}).get("ts", correction.get("ts")),
            }
        )
    return resolved


def load_records(path: str | Path) -> list[dict]:
    return resolve_records(load_events(path))


def approved_rules(records: Iterable[dict]) -> list[dict]:
    """Only approved entries with a proposed rule can become a rule."""
    return [r for r in records if r.get("status") == "approved" and r.get("rule")]


def _next_id(path: Path) -> str:
    maximum = 0
    for event in load_events(path):
        if event.get("type") != "correction":
            continue
        match = _ID_RE.match(str(event.get("id", "")))
        if match:
            maximum = max(maximum, int(match.group(1)))
    return f"c-{maximum + 1:04d}"


def append_correction(
    path: str | Path,
    class_: str,
    text: str,
    *,
    rule: str | None = None,
    note: str | None = None,
    now: str | None = None,
) -> dict:
    """Append one correction as-is. Returns the appended event."""
    class_ = (class_ or "").strip()
    text = (text or "").strip()
    if not class_:
        raise ValueError("class is required (use --class auto to cluster)")
    if not text:
        raise ValueError("text is required")
    event = {
        "type": "correction",
        "schema_version": SCHEMA_VERSION,
        "id": _next_id(Path(path)),
        "ts": now or _now(),
        "class": class_,
        "text": text,
        "rule": (rule or "").strip() or None,
        "note": (note or "").strip() or None,
    }
    _append(Path(path), event)
    return event


def append_status(
    path: str | Path,
    entry_id: str,
    status: str,
    *,
    reason: str | None = None,
    now: str | None = None,
) -> dict:
    """Append a status event; the correction itself is never modified."""
    if status not in STATUSES:
        raise ValueError(f"status must be one of: {', '.join(STATUSES)}")
    events = load_events(path)
    if not any(
        event.get("type") == "correction" and event.get("id") == entry_id
        for event in events
    ):
        raise KeyError(f"unknown correction id {entry_id!r}")
    event = {
        "type": "status",
        "schema_version": SCHEMA_VERSION,
        "id": entry_id,
        "status": status,
        "reason": (reason or "").strip() or None,
        "ts": now or _now(),
    }
    _append(Path(path), event)
    return event


def _new_class_id(text: str, existing: set[str]) -> str:
    ordered = [
        token
        for token in _TOKEN_RE.findall((text or "").lower())
        if token not in _STOPWORDS
    ]
    slug = "-".join(ordered[:3])[:40].strip("-") or "correction"
    candidate = f"class-{slug}"
    if candidate in existing:
        digest = hashlib.sha256(" ".join(ordered).encode()).hexdigest()[:6]
        candidate = f"{candidate}-{digest}"
    return candidate


def _best_class(text: str, records: Iterable[dict]) -> tuple[str | None, float]:
    tokens = _tokens(text)
    best_class: str | None = None
    best_score = 0.0
    for record in records:
        score = _jaccard(tokens, _tokens(record.get("text") or ""))
        if score > best_score:
            best_score = score
            best_class = record.get("class")
    return best_class, best_score


def classify(text: str, records: Iterable[dict]) -> str:
    """Return an existing class for text, or a deterministic new class id."""
    items = list(records)
    best_class, best_score = _best_class(text, items)
    if best_class and best_score >= SIMILARITY_THRESHOLD:
        return best_class
    existing = {c for record in items if (c := record.get("class")) is not None}
    return _new_class_id(text, existing)


def suggest_class(text: str, records: Iterable[dict]) -> str | None:
    """Best existing class for text, or None when it is a new class."""
    best_class, best_score = _best_class(text, records)
    return best_class if best_class and best_score >= SIMILARITY_THRESHOLD else None


def _counts(records: Iterable[dict]) -> Counter:
    return Counter((r["class"], r["status"]) for r in records)


def _cmd_add(args: argparse.Namespace) -> int:
    path = _ledger_path(args.ledger)
    records = load_records(path)
    class_ = args.class_ or "auto"
    if class_ == "auto":
        class_ = classify(args.text, records)
    event = append_correction(
        path,
        class_,
        args.text,
        rule=args.rule,
        note=args.note,
    )
    print(f"added {event['id']} class={class_} status=proposed")
    return 0


def _cmd_query(args: argparse.Namespace) -> int:
    records = load_records(_ledger_path(args.ledger))
    if args.class_:
        records = [r for r in records if r["class"] == args.class_]
    if args.status != "any":
        records = [r for r in records if r["status"] == args.status]
    if args.json:
        print(json.dumps(records, indent=2, ensure_ascii=False))
        return 0
    if not records:
        print("ledger is empty")
        return 0
    print(f"{'id':<8} {'class':<24} {'status':<10} rule/text")
    for record in records:
        detail = record.get("rule") or record.get("text") or ""
        detail = detail.replace("\n", " ")[:100]
        print(
            f"{record['id']:<8} {record['class']:<24} {record['status']:<10} {detail}"
        )
    print("\nper class/status:")
    for (class_, status), count in sorted(_counts(records).items()):
        print(f"  {class_:<24} {status:<10} {count}")
    return 0


def _cmd_status(args: argparse.Namespace) -> int:
    path = _ledger_path(args.ledger)
    event = append_status(path, args.id, args.status, reason=args.reason)
    print(f"{event['id']} -> {event['status']}")
    return 0


def _cmd_suggest_class(args: argparse.Namespace) -> int:
    records = load_records(_ledger_path(args.ledger))
    print(suggest_class(args.text, records) or "new")
    return 0


def build_parser() -> argparse.ArgumentParser:
    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument(
        "--ledger",
        default=None,
        help=f"JSONL path (default: ./{DEFAULT_LEDGER} or $CORRECTION_RULE_LEDGER)",
    )
    sub = parser.add_subparsers(dest="command", required=True)

    add = sub.add_parser("add", help="append a correction as-is")
    add.add_argument(
        "--class", dest="class_", default="auto", help="task class (or auto)"
    )
    add.add_argument("--text", required=True, help="the correction, verbatim")
    add.add_argument(
        "--rule", default=None, help="proposed rule (not approved by itself)"
    )
    add.add_argument("--note", default=None)
    add.set_defaults(func=_cmd_add)

    query = sub.add_parser("query", help="show entries and per-class counts")
    query.add_argument("--class", dest="class_", default=None)
    query.add_argument("--status", default="any", choices=("any",) + STATUSES)
    query.add_argument("--json", action="store_true")
    query.set_defaults(func=_cmd_query)

    status = sub.add_parser(
        "status", help="mark a correction approved/rejected (append-only)"
    )
    status.add_argument("id")
    status.add_argument("--status", required=True, choices=STATUSES)
    status.add_argument("--reason", default=None)
    status.set_defaults(func=_cmd_status)

    suggest = sub.add_parser("suggest-class", help="suggest an existing class for text")
    suggest.add_argument("text")
    suggest.set_defaults(func=_cmd_suggest_class)
    return parser


def main(argv: list[str] | None = None) -> int:
    args = build_parser().parse_args(argv)
    try:
        return args.func(args)
    except (KeyError, ValueError, OSError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 2


if __name__ == "__main__":
    raise SystemExit(main())
