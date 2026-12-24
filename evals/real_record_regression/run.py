"""Run the real-record regression cases and print a pass/fail table.

    python -m evals.real_record_regression [--cases DIR] [--out report.json]

Exit code 0 when every case passes, 1 when any case fails or is invalid, 2 on
usage errors. The report records expected vs actual outcome and the declared
failure_class per case; it never runs a model or a live provider.
"""

from __future__ import annotations

import argparse
import json
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Sequence

HERE = Path(__file__).resolve().parent
REPO_ROOT = HERE.parents[1]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

from evals.real_record_regression.replay import evaluate_case


def load_cases(cases_dir: Path) -> list[dict]:
    cases = []
    for path in sorted(cases_dir.glob("*.json")):
        try:
            cases.append(json.loads(path.read_text(encoding="utf-8")))
        except json.JSONDecodeError as exc:
            cases.append({"id": path.stem, "synthetic": False, "failure_class": "other",
                          "expected_outcome": "completed", "tool_calls_ringkas": [],
                          "_error": f"invalid JSON: {exc}"})
    return cases


def run(cases_dir: Path) -> dict:
    cases = load_cases(cases_dir)
    rows = [evaluate_case(case) for case in cases]
    passed = sum(1 for row in rows if row["status"] == "pass")
    return {
        "generated_at": datetime.now(UTC).isoformat(),
        "cases_dir": str(cases_dir),
        "cases_total": len(rows),
        "passed": passed,
        "failed": len(rows) - passed,
        "cases": rows,
    }


def main(argv: Sequence[str] | None = None) -> int:
    parser = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    parser.add_argument("--cases", type=Path, default=HERE / "cases", help="directory of case JSON files")
    parser.add_argument("--out", type=Path, default=None, help="write the JSON report here")
    args = parser.parse_args(argv)

    if not args.cases.is_dir():
        print(f"error: cases directory not found: {args.cases}", file=sys.stderr)
        return 2

    report = run(args.cases)
    width = max((len(str(row["id"])) for row in report["cases"]), default=4)
    for row in report["cases"]:
        if row["status"] == "pass":
            line = f"PASS  {row['id']:<{width}}  {row['expected_outcome']:<22}  {row['failure_class']}"
        elif row["status"] == "invalid":
            line = f"INVALID  {row['id']:<{width}}  {row.get('reason', '')}"
        else:
            line = (f"FAIL  {row['id']:<{width}}  expected={row['expected_outcome']} "
                    f"actual={row['actual_outcome']}  {row['failure_class']}")
        print(line)

    print(f"\n{report['passed']}/{report['cases_total']} passed")
    if args.out:
        args.out.write_text(json.dumps(report, indent=2, ensure_ascii=False) + "\n", encoding="utf-8")
        print(f"report: {args.out}")
    return 0 if report["failed"] == 0 else 1


if __name__ == "__main__":
    raise SystemExit(main())