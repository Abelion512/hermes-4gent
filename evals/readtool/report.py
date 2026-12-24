"""Compare read-tool eval result sets (baseline vs feature labels).

Usage:
  python3 evals/readtool/report.py --labels baseline feat-fifo-guard
  python3 evals/readtool/report.py --labels baseline feat-fifo-guard --dataset-a A.yaml --dataset-b B.yaml
  python3 evals/readtool/report.py --labels baseline feat-fifo-guard --model qwen_qwen3.8-max
"""

from __future__ import annotations

import argparse
import json
import sys
from collections import defaultdict
from pathlib import Path
from statistics import mean

REPO_ROOT = Path(__file__).resolve().parents[2]
if str(REPO_ROOT) not in sys.path:
    sys.path.insert(0, str(REPO_ROOT))

# The helper lives one level up (evals/_dataset_version.py); this checkout-root
# bootstrap lets the script run from any cwd without changing the CLI.
from evals._dataset_version import (
    DatasetVersionError,
    assert_comparable,
    load_manifest,
)

RESULTS = Path(__file__).resolve().parent / "results"

METRICS = ["score", "api_turns", "tool_calls", "read_file_calls", "total_tokens", "wall_s"]


def load_label(
    label: str, model_filter: str | None, root: Path | None = None
) -> dict:
    """-> {model: {task_id: {metric: [values across reps]}}}"""
    out: dict = defaultdict(lambda: defaultdict(lambda: defaultdict(list)))
    base = Path(root) if root is not None else RESULTS
    root = base / label
    if not root.is_dir():
        raise SystemExit(f"no results for label '{label}' under {root}")
    for model_dir in sorted(root.iterdir()):
        if model_filter and model_dir.name != model_filter:
            continue
        for rep_file in sorted(model_dir.glob("rep*.json")):
            data = json.loads(rep_file.read_text())
            for rec in data["records"]:
                if rec.get("error"):
                    # count errored task-runs as score 0 but keep them in the
                    # denominator; efficiency metrics excluded (not comparable)
                    out[model_dir.name][rec["task_id"]]["score"].append(0.0)
                    out[model_dir.name][rec["task_id"]]["errors"].append(1)
                    continue
                for metric in METRICS:
                    if metric in rec and rec[metric] is not None:
                        out[model_dir.name][rec["task_id"]][metric].append(rec[metric])
    return out


def fmt(v: float, metric: str) -> str:
    if metric == "score":
        return f"{v:.3f}"
    if metric == "wall_s":
        return f"{v:.0f}s"
    return f"{v:,.0f}"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--labels", nargs="+", required=True)
    ap.add_argument("--model", default=None, help="model slug filter (dir name)")
    ap.add_argument(
        "--dataset-a",
        default=None,
        help="dataset.yaml (or directory containing it) for the first label",
    )
    ap.add_argument(
        "--dataset-b",
        default=None,
        help="dataset.yaml (or directory containing it) for the second label",
    )
    ap.add_argument(
        "--results",
        default=None,
        help="results directory (default: evals/readtool/results)",
    )
    args = ap.parse_args()

    def load_manifest_arg(value: str) -> dict:
        path = Path(value)
        if path.is_dir():
            path = path / "dataset.yaml"
        return load_manifest(path)

    def resolve_datasets(results_root: Path) -> tuple[dict, dict] | None:
        if args.dataset_a or args.dataset_b:
            if not (args.dataset_a and args.dataset_b):
                raise SystemExit("--dataset-a and --dataset-b must be provided together")
            return load_manifest_arg(args.dataset_a), load_manifest_arg(args.dataset_b)
        auto = results_root.parent / "dataset.yaml"
        if auto.is_file():
            manifest = load_manifest(auto)
            return manifest, manifest
        print(
            "warning: no dataset manifest found; comparability is unverified. "
            "Pass --dataset-a/--dataset-b to check criteria hashes.",
            file=sys.stderr,
        )
        return None

    results_root = Path(args.results).resolve() if args.results else RESULTS
    sets = {lbl: load_label(lbl, args.model, results_root) for lbl in args.labels}
    datasets = resolve_datasets(results_root)
    if datasets is not None:
        first, second = datasets
        try:
            assert_comparable(first, second, allow_version_bump=True)
        except DatasetVersionError as exc:
            print(f"NOT COMPARABLE — criteria changed: {exc}")
            print("No averages or deltas are shown for datasets with different criteria.")
            return 2
        if first["version"] != second["version"]:
            print(
                f"Note: dataset version {first['version']} -> {second['version']} "
                "(same criteria hash); comparison is labeled across versions."
            )

    models = sorted({m for s in sets.values() for m in s})

    for model in models:
        print(f"\n=== {model} ===")
        task_ids = sorted(
            {t for lbl in args.labels for t in sets[lbl].get(model, {})}
        )
        # Per-task score table
        header = f"{'task':<22}" + "".join(f"{lbl:>24}" for lbl in args.labels)
        print(header)
        print("-" * len(header))
        for tid in task_ids:
            row = f"{tid:<22}"
            for lbl in args.labels:
                vals = sets[lbl].get(model, {}).get(tid, {})
                sc = vals.get("score", [])
                turns = vals.get("api_turns", [])
                tok = vals.get("total_tokens", [])
                cell = (
                    f"{mean(sc):.2f} ({len(sc)}r) "
                    f"t={mean(turns):.1f} " if turns else f"{mean(sc):.2f} ({len(sc)}r) t=? "
                ) if sc else "—"
                if sc and tok:
                    cell += f"tk={mean(tok)/1000:.0f}k"
                row += f"{cell:>24}"
            print(row)
        # Aggregates
        print()
        for metric in METRICS:
            row = f"{'MEAN ' + metric:<22}"
            base_val = None
            for lbl in args.labels:
                per_task = []
                for tid in task_ids:
                    vals = sets[lbl].get(model, {}).get(tid, {}).get(metric, [])
                    if vals:
                        per_task.append(mean(vals))
                if per_task:
                    v = mean(per_task)
                    delta = ""
                    if base_val is not None and base_val != 0:
                        pct = (v - base_val) / base_val * 100
                        delta = f" ({pct:+.0f}%)"
                    if base_val is None:
                        base_val = v
                    row += f"{fmt(v, metric) + delta:>24}"
                else:
                    row += f"{'—':>24}"
            print(row)
    print(
        "\nNote: efficiency means are per-task means over reps, then averaged "
        "across tasks (never sums). Errored runs score 0 but are excluded "
        "from efficiency means."
    )
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
