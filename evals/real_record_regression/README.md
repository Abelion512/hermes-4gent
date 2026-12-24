# Real-record regression set (redacted, synthetic)

A permanent channel from "a failure happened" to "the eval set knows about it":
ten small cases, replayed offline, with a redaction gate.

**These are synthetic fixtures, not recordings.** They are generated for this
directory and contain no real session ids, user text, paths or credentials. The
original recordings live in the operator's private `state.db` and are never
committed; the harness deliberately does not need them.

## Run

```bash
python -m evals.real_record_regression            # table, exit 1 on any failure
python -m evals.real_record_regression --out report.json
```

Exit codes: `0` all pass, `1` any failure/invalid case, `2` bad arguments.

Each case is a JSON object:

| field | meaning |
|---|---|
| `id` | stable case id (`rr-NNN`) |
| `title` | one-line description |
| `synthetic` | must be `true`; a recording without this flag is rejected |
| `source` | provenance note (`kind: synthetic` here) |
| `prompt` | the fictional user prompt |
| `tool_calls_ringkas` | compact transcript: `seq`, `tool`, `args_summary`, `result_class` (`success`/`error`/`timeout`), optional `error_class` |
| `retry_budget` | retries available under the replay policy |
| `expected_outcome` | `completed`, `recovered_after_error`, `failed_permanently` or `timeout` |
| `failure_class` | `tool_friction`, `goal_loop`, `delegation_timeout`, `compaction` or `other` (the taxonomy the post-mortem forensics use) |
| `notes` | why the case exists |

## Replay policy (MODELED)

`evals/real_record_regression/replay.py` replays a transcript under an explicit,
documented policy: success advances; an error with budget left is retried (budget
is per failing call signature, so a repeated identical call is a loop, not a new
attempt); fatal classes (`authentication_error`, `permission_denied`,
`quota_exceeded`) never retry; a retried timeout that is later followed by a
success is `recovered_after_error`, an exhausted one is `timeout`; otherwise
`failed_permanently`.

This is a **harness choice, not Hermes behavior**. It gates the case set and the
replay bookkeeping. Whether the real agent loop behaves as the case assumes needs
live runs against a provider, which is out of scope here (and would need real
recordings plus a model).

## Redaction

`redact.py --check PATH...` fails (exit 2) on JWTs, `sk-`/`rk-`/`ghp_`/`xox...`
keys, e-mails, private IPs, `/home/...` and `/Users/...` paths, and `/mnt|/media|
/srv|/opt/...` paths. It prints pattern names only, never the matched value, and
never auto-downgrades a hit. `--write SRC DST` produces a redacted copy.

Regex redaction catches common shapes, not every possible secret: human review is
still required before anything is published. The shipped case set passes `--check`.

## What this does not cover

- No real recordings (none are available in this checkout; see
  `evals/postmortem/README.md`, "What is NOT here").
- No model, no network, no provider behavior.
- No CI workflow yet: adding one needs the repo's CI conventions and a lint pass
  (`scripts/check`), and the case set should stabilize first. A
  `workflow_dispatch` + weekly schedule running `python -m evals.real_record_regression`
  is the intended next step.