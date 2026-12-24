# Declarative task specs with a held-out split (`evals/task_spec/`)

A **task spec** is JSON data: tasks, a train/held-out split, a fixed list of
candidate prompts and a budget. `runner.py` scores every candidate on the train
split first, then freezes the candidate list and scores each candidate once on
the held-out split. It never selects a candidate — held-out scores are reported
per candidate so the choice stays auditable.

This is an offline harness for prompt *measurement*. It contains no optimizer:
proposing candidates is a human (or a separate model-assisted) step, and the
candidate list in the spec is the bounded change space.

## Spec shape

```json
{
  "schema": 1,
  "id": "count-lines",
  "tasks": [
    {"id": "train-a", "prompt": "...", "fixtures": {"notes.txt": "a\nb\nc\n"},
     "metric": "exact", "expected": "3"},
    {"id": "heldout-a", "prompt": "...", "fixtures": {"notes.txt": "d\ne\nf\ng\n"},
     "metric": "exact", "expected": "4"}
  ],
  "train_ids": ["train-a"],
  "heldout_ids": ["heldout-a"],
  "budget": {"max_turns": 8, "max_tool_calls": 20, "max_seconds": 60},
  "variants": [{"name": "baseline", "instruction": ""},
               {"name": "brief", "instruction": "Reply with only the number."}],
  "max_variants": 4
}
```

* `fixtures` are relative path → file content, written into a throw-away
  workspace per cell. Paths cannot escape the workspace.
* `metric` is `exact` (normalized equality with `expected`), `contains`
  (all of `must_contain` appear) or `rubric` (weighted `criteria` keywords,
  deterministic — not an LLM judge). Rubrics are keyword coverage, so they
  measure what they list, not quality in general.
* `train_ids` / `heldout_ids` must partition the tasks, be non-empty and
  disjoint. Validation fails on overlap, on a task in no split, on a held-out
  id appearing in a train prompt/fixture, and on a held-out fixture that is
  byte-identical (after whitespace normalization) to a train fixture.
* `variants` are instructions prepended to the task prompt; `max_variants`
  caps the candidate list. A held-out id inside a variant instruction is
  rejected at validation.

`schema.json` is the JSON Schema for the same shape. `spec.py` is the
authoritative runtime validator (stdlib only); the two are kept in sync by the
tests, which remove each required key and assert validation fails.

## Running

```bash
# offline mechanics: fixed answers, no model, no tools
python3 -m evals.task_spec.runner \
  --spec example_spec.json \
  --worker fake --answers example_answers.json \
  --out report.json

# a real worker: any module exposing (prompt, task, workspace) ->
# {"answer": str, "turns": int, "tool_calls": int}
python3 -m evals.task_spec.runner \
  --spec my_spec.json --worker my_worker:run --out report.json
```

Exit codes: `0` report written, `1` invalid spec (nothing run), `2` budget
exhausted in at least one cell (report still written). Budget exhaustion is a
result, not a crash.

`example_answers.json` maps task id → answer for the fake worker; it is
test/demo data, not a measurement.

## What this does not do

* No automatic prompt optimization and no optimizer in core: Hermes does not
  rewrite prompts on its own, and this directory does not either. For DSPy-style
  pipelines (MIPRO/COPRO) use the optional
  `optional-skills/mlops/research/dspy` skill, subject to the same train/held-out
  discipline.
* No LLM-judge rubric: a rubric here is weighted keywords. Open-ended quality
  needs a judge, which needs a model and is out of scope for this offline patch.
* Small held-out sets are noisy (two or three tasks is a smoke test, not a
  result). Use a larger split and several repetitions before drawing conclusions.
* Prompt optimization can overfit the train split; the held-out report exists to
  expose that, not to prevent it.