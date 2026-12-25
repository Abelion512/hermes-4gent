---
sidebar_position: 20
title: "Prompt Optimization (Declarative Specs)"
description: "How to describe a task, split train/held-out, and measure candidate prompts offline with evals/task_spec; what Hermes does not do."
---

# Prompt Optimization (Declarative Specs)

Hermes does not optimize prompts automatically. It does not rewrite a system
prompt, pick a candidate, or run an optimizer in the background, and this
document does not add one to core. What exists is an offline harness for
**measuring** candidate prompts against a declared task, plus a discipline for
keeping the measurement honest.

If you want DSPy-style pipelines (MIPRO/COPRO), use the optional
`optional-skills/mlops/research/dspy` skill. It is a workflow, not an
integration: it still needs the same train/held-out split and the same rule
below. Nothing in core imports DSPy.

## The task spec

A spec is JSON data, not code. It says what the task is, which tasks are for
building candidates and which are only for reporting, what counts as a good
answer, and what budget a candidate gets.

```json
{
  "schema": 1,
  "id": "count-lines",
  "tasks": [
    {"id": "train-a", "prompt": "Count the lines in notes.txt and reply with only the number.",
     "fixtures": {"notes.txt": "alpha\nbeta\ngamma\n"},
     "metric": "exact", "expected": "3"},
    {"id": "heldout-a", "prompt": "Count the lines in notes.txt and reply with only the number.",
     "fixtures": {"notes.txt": "red\ngreen\nblue\nindigo\n"},
     "metric": "exact", "expected": "4"}
  ],
  "train_ids": ["train-a"],
  "heldout_ids": ["heldout-a"],
  "budget": {"max_turns": 8, "max_tool_calls": 20, "max_seconds": 60},
  "variants": [
    {"name": "baseline", "instruction": ""},
    {"name": "brief", "instruction": "Reply with only the number, no other text."}
  ],
  "max_variants": 4
}
```

* `tasks` — each has an `id`, a `prompt`, optional inline `fixtures`
  (relative path → file content), and a `metric`.
* `metric` — `exact` (normalized equality with `expected`), `contains` (all of
  `must_contain` appear), or `rubric` (weighted keyword `criteria`). The rubric
  is deterministic keyword coverage, not an LLM judge; it measures what it
  lists, not general quality.
* `train_ids` / `heldout_ids` — must partition the tasks, be non-empty and
  disjoint. A held-out id inside a train prompt/fixture, or a held-out fixture
  identical to a train fixture, is rejected as leakage.
* `variants` — the bounded candidate space: an instruction prepended to the task
  prompt. `max_variants` caps the list. A held-out id inside a variant is
  rejected, so candidates cannot be written from held-out material.
* `budget` — per-cell ceilings on turns, tool calls and seconds.

`evals/task_spec/schema.json` describes the same shape; `evals/task_spec/spec.py`
is the runtime validator (stdlib only). The tests keep the two in sync.

## Train and held-out: the rule that matters

1. Candidates are built and compared on `train_ids` only.
2. The candidate list is frozen.
3. Each candidate is then scored once on `heldout_ids`, and the report lists
   every candidate's held-out score and cost.

The runner never selects a candidate from held-out scores. Selecting on the
same data you report on turns the held-out split into a training set and hides
the optimism the split exists to catch. Choose a candidate using train results
(if you must choose at all), then read the held-out column as a separate,
auditable measurement — not as the input to the choice.

Cost is recorded per candidate and per split (turns, tool calls, seconds), so a
candidate that wins on score by spending ten times as much is visible.

## Running it

```bash
# offline mechanics: fixed answers, no model, no tools
python3 -m evals.task_spec.runner \
  --spec evals/task_spec/example_spec.json \
  --worker fake --answers evals/task_spec/example_answers.json \
  --out report.json

# a real worker: any module exposing (prompt, task, workspace) ->
# {"answer": str, "turns": int, "tool_calls": int}
python3 -m evals.task_spec.runner \
  --spec my_spec.json --worker my_worker:run --out report.json
```

Exit codes: `0` report written, `1` invalid spec (nothing runs), `2` budget
exhausted in at least one cell (the report is still written). Budget exhaustion
is a result, not a crash.

The `--worker fake` path and `evals/task_spec/fake_worker.py` are mechanics
tests, not measurements: they answer from a fixed map and say nothing about a
prompt. A real run needs a worker that calls a model, and credentials; that
comparison is a manual, credentialed run and is not claimed by the harness.

Interpreting results: a held-out set of two or three tasks is a smoke test, not
a result. Before drawing a conclusion, use a larger split (tens of tasks) and
several repetitions, and report cost alongside score. Prompt optimization can
make a prompt fit the train split; the held-out column is there to expose that,
not to prevent it.

## What this is not

* Not an optimizer in core, and not an automatic prompt rewrite in Hermes.
* Not an LLM-judge rubric: keyword rubrics are deterministic; open-ended quality
  needs a judge and a model, which is out of scope here.
* Not a replacement for task-specific graders. The spec metric scores the final
  answer; artifact-level checks (files, traces) belong in a task-specific
  grader, as in `evals/novel_tasks/`.

## Related

* `evals/task_spec/` — spec format, validator, runner, fake worker, example.
* `evals/novel_tasks/` — agentic novel tasks with per-attempt budgets and a
  score/cost report (exit `2` on budget exhaustion).
* `optional-skills/mlops/research/dspy` — DSPy optimization workflow (MIPRO/
  COPRO), subject to the same train/held-out discipline.