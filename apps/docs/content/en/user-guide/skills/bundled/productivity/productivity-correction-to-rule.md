---
title: "Correction To Rule — Turn repeated feedback into approved local rules"
sidebar_label: "Correction To Rule"
description: "Turn repeated feedback into approved local rules"
---

<!-- This page is auto-generated from the skill's SKILL.md by apps/docs/scripts/generate-skill-docs.py. Edit the source SKILL.md, not this page. -->

# Correction To Rule

Turn repeated feedback into approved local rules.

## Skill metadata

| | |
|---|---|
| Source | Bundled (installed by default) |
| Path | `skills/productivity/correction-to-rule` |
| Version | `1.0.0` |
| Author | Hermes Agent |
| License | MIT |
| Platforms | linux, macos, windows |
| Tags | `Corrections`, `Rules`, `Ledger`, `Feedback` |

## Reference: full SKILL.md

:::info
The following is the complete skill definition that Hermes loads when this skill is triggered. This is what the agent sees as instructions when the skill is active.
:::

# Correction to Rule Skill

Turn repeated user corrections into a reviewed rule or skill update. The ledger is evidence, not memory: it keeps every correction exactly as said, never edits or deletes it, and only explicitly approved entries can become rules.

Use this when the same task class has been corrected at least three times in a project or session window, and the correction is a stable preference rather than a one-off complaint. Do not use it for one-off corrections, corrections that contradict an explicit instruction, or any text containing credentials; redact secrets before recording and keep the ledger local.

## When to Use

- The same failure or preference keeps returning: the same command, format, path, tool choice, or output shape is corrected again.
- You have enough separate examples to describe a class, not just three similar words.
- You can propose one concrete rule with an example, a counter-example, and a check.
- The user is available to approve or reject the proposal before any skill or rule write.

Don't use for: a single correction; a correction that conflicts with a system/developer instruction; a preference that is really a one-off task detail; or a class where the failure modes differ even though the wording overlaps.

## Prerequisites

- `skill_view` to read the current skill and `skill_manage` (or `patch`) to apply an approved edit.
- The helper `scripts/ledger.py` beside this skill (Python standard library; no model call).
- A ledger path. Default: `./correction-rules.jsonl` in the current directory. Pin it with `--ledger` or `CORRECTION_RULE_LEDGER` so the ledger does not split when the working directory changes.
- Explicit user approval before writing a skill, memory, or project rule. A `proposed` ledger entry is not approval.

## How to Run

Run from the project directory and point `SKILL_SCRIPT` at this skill's `scripts/ledger.py`; the ledger stays local plain text and is never sent to a model or shared.

```bash
# from the project directory; SKILL_SCRIPT is this skill's scripts/ledger.py
SKILL_SCRIPT=/path/to/skills/productivity/correction-to-rule/scripts/ledger.py
LEDGER=./correction-rules.jsonl

python3 "$SKILL_SCRIPT" --ledger "$LEDGER" add --class pip-install --text "don't use pip install in this project" --rule "Use uv pip install or edit requirements.txt; never run pip install in the project."
python3 "$SKILL_SCRIPT" --ledger "$LEDGER" query --json
python3 "$SKILL_SCRIPT" --ledger "$LEDGER" status c-0001 --status approved --reason "confirmed as a project rule"
```

`add` stores the correction verbatim and marks it `proposed`. `status` appends an append-only status event; the original correction line stays in the file. There is no delete command by design.

## Quick Reference

| Need | Command |
| --- | --- |
| Propose a class for free text | `suggest-class "the correction text"` |
| Add a correction | `add --class CLASS --text "..."` |
| Add with a proposed rule | `add --class CLASS --text "..." --rule "..."` |
| Show entries | `query [--class CLASS] [--status proposed\|approved\|rejected] [--json]` |
| Approve or reject | `status ID --status approved\|rejected [--reason "..."]` |

Class names are claimed by the agent or the user. `auto` clusters by token overlap and only proposes; when it returns a new class, confirm that the failure mode really is the same before treating the entries as one rule.

## Procedure

1. **Cluster, don't assume.** Collect the corrections for the task class. Run `suggest-class` for each. If it returns `new`, ask the user to confirm the class before grouping; similar wording can mean different failures. A class needs a shared failure mode and a shared fix.
2. **Record as-is.** Add each correction with `add`, using the confirmed class. Include `--rule` only as a proposal, never as an approved rule. The original wording, paths, and details stay verbatim; redact credentials before this step.
3. **Propose one rule.** Use the template below: one `when`, one `always`, one `never`, a positive example, a counter-example, and a check. If the examples need different rules, split the class instead of broadening one rule.
4. **Ask for explicit approval.** Show the rule text and the ledger ids. Wait for a clear approval or an explicit edit. If rejected, append a `rejected` status with the reason and do not retry without new signal.
5. **Apply only after approval.** Update the skill or project rule with `skill_manage`/`patch`; do not edit the ledger entry or delete the correction. Record which ledger ids approved the change.
6. **Verify.** Run the rule's check on the example and the counter-example. If it fails, mark the proposal rejected or needs revision with the reason; do not claim the rule works.

## Rule Template

```text
When <task class or situation>:
  always: <behavior>
  never: <opposite behavior>
  example: <input that should pass>
  counter-example: <input that must not trigger it>
  check: <command, test, or manual assertion>
```

Example: when installing Python dependencies in this repository, always use `uv pip install` or edit `requirements.txt`; never run `pip install` in the project. Example: adding a package updates the lockfile or requirements file. Counter-example: a disposable container outside the repository is explicitly allowed. Check: the project's dependency/CI check, if one exists; otherwise state the manual check that would catch a direct `pip install`.

## Pitfalls

- Three similar words are not one rule. Split the class when the failure mode or fix differs.
- Corrections can contain paths or secrets. Keep the ledger local, redact credentials before adding, and never paste credentials into a skill.
- The ledger is not approval. `proposed` and `rejected` entries are not rules; only `approved` entries with a rule may be applied.
- Auto-clustered classes are suggestions. The human confirms the class and the rule.
- A rejection is recorded so the same proposal is not repeated without new signal.
- The ledger is append-only; if a correction was recorded wrong, add a correction or note that supersedes it rather than editing the old line.

## Verification

- `query --status approved` lists only approved entries with rules; proposed and rejected entries do not appear.
- After any status change, the raw JSONL still contains the original correction line and only gains a status line.
- The applied rule passes its check on the example and behaves as specified on the counter-example.
- A rejected entry never appears in `approved_rules` (the helper's filtered view) or in the applied rule.
