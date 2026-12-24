# Novel-task adaptability battery (`evals/novel_tasks/`)

Six tasks that must be solved cold: file/terminal work with a deterministic
grader, scored from the workspace and the final answer. None of their ids,
prompts or fixtures come from another eval suite (asserted by
`tests/evals/test_novel_tasks.py`).

The point is adaptability **plus cost**: a task that passes only after three
attempts is not the same result as one that passes on the first. The report
keeps the final score and the cost separate — mean score, attempts until
success, and total turns/tool calls/seconds.

Each attempt gets a fresh workspace with the task fixtures and a per-task budget
(`max_turns`, `max_tool_calls`, `max_seconds`; overridable per task). Attempts
continue after a failure or error up to `--max-attempts`; a budget breach stops
that task immediately, because retrying cannot raise a ceiling. Exit codes:

| code | meaning |
|---|---|
| 0 | every selected task passed |
| 1 | at least one task failed or errored, no budget breach |
| 2 | budget exhausted (still a result, never a traceback) |

## Running

```bash
# offline mechanics only: a scripted fake worker, no model, no tools
python3 -m evals.novel_tasks.runner \
  --worker fake --script example_script.json \
  --out /tmp/novel-report --tasks csv_drop_invalid_rows

# a real worker: any module exposing worker(task, ctx) -> dict | None
python3 -m evals.novel_tasks.runner --worker my_worker:run --out /tmp/novel-report
```

`--worker fake` needs a script: `{"<task id>": [{"files": {...}, "answer": "...",
"turns": 2, "tool_calls": 1}, ...]}`, one entry per attempt; an entry with
`"error"` simulates a crashed worker. It exists to exercise attempts, budgets
and report shape — it says nothing about whether a prompt or model is good.

A real worker must enforce the budget itself and raise `BudgetExceeded` when it
hits a ceiling; the harness also enforces ceilings after the fact and marks the
attempt `budget_exhausted`. The report separates score from cost and records
`attempts_until_success` per task; cost alone never decides pass/fail.

## Not established here

* Real cost and real quality need a model and credentials; an offline report
  tests mechanics, not capability. That comparison is a manual, credentialed
  run and is not claimed by this patch.
* "Novel" cannot be proven absolutely — only that no id/prompt text is reused
  from another suite, which the contamination test checks. Human review and
  pinned task content (no silent edits) are the rest.
* Programmatic graders only cover testable criteria; tasks with open-ended
  outcomes would need a judge and are out of scope.