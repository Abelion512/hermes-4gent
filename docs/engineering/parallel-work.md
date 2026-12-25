# Parallel Work

How agents work on the same repos at the same time. This file is the canonical version: every other
repo carries the short block below and points here. Owner: Abelion512.

## The short block

Copy this into another repo's `AGENTS.md` unchanged. Do not copy this file.

````markdown
## Parallel work

Canonical: https://github.com/Abelion512/hermes-4gent/blob/main/docs/engineering/parallel-work.md

1. One case, one owner. Claim it in the queue, then branch; one branch has one writer.
2. Branches run in parallel. Merges run one at a time, through the same gate.
3. Do not wait on another PR's CI. If your PR is waiting, work another branch.
4. CI verifies the work. Your own "green" claim does not.
5. Report the head sha and the status of each lane, not prose.
6. A UI change without visual proof in the PR body is not done.
````

## Where the block goes

Repos that carry it today: `Abelion512/Stellarium`, `Abelion512/abelion-hermes-plugins`,
`Abelion512/W`. Each has an `AGENTS.md` its agents read; a repo without one gets no block until it
has one. Add the repo here when it does.

Where the short block and this file disagree, this file wins and the block is stale: change a rule
here first, then re-copy the block.

## Multi-agent

Commit identity, from the root `AGENTS.md` § Commit identity (that section is authoritative):

| Agent | Commits as |
|---|---|
| Instinct | `Abelion512 <agen.salva@gmail.com>` |
| Every other agent (OpenCode, a local Hermes, belbelion) | `belbelion <chrysler2530@gmail.com>` |

Area ownership is `.github/CODEOWNERS`: CI workflows, `scripts/ci/`, `scripts/check`,
`scripts/code_health/`, the prompt-surface fixtures, CodeQL scope and the dependency manifests need
`@Abelion512`. Read it before touching those paths; a path you do not own waits for its owner's
review, not for a second opinion.

One case, one owner. Claim before you branch. Two agents on one case produce two branches for one
change, and the later one is closed with its work thrown away: `progress.md` records #134 rebuilt as
#145 because its branch carried 104 files of merged upstream history.

One branch, one writer. A branch is one agent's workspace. `ci.yaml` and `codeql.yml` group runs by
PR number and cancel in progress, so a second writer's push kills the first writer's running checks
and leaves one head that nobody has verified.

## Multi-case

The queue is the repository's issue list, one case per issue; `progress.md` records state, not plans.

1. Claim the case first: assign the issue to yourself or comment that you take it, and name it in
   the PR you open. Claiming is what makes a case yours; the branch is not.
2. A case nobody claimed is free. A case claimed by another agent is not touched: no branch, no
   passing fix, no "while I was here". Report it instead.
3. Claiming is not a merge queue. Claim three cases, run three branches, merge them one at a time.

## The six rules

| # | Rule | Why, in one line | Cost when broken | Evidence |
|---|---|---|---|---|
| 1 | One case, one owner; one branch, one writer | A case split across two writers duplicates the work and loses commits | A closed PR and a re-do | `progress.md`: #134 rebuilt as #145 |
| 2 | Branches run in parallel, merges run one at a time through the same gate | A merge lands on a `main` the other PR never tested | A merge that silently reverts newer work, then a rebase and a re-run | Root `AGENTS.md` § Commits and PRs |
| 3 | Do not wait on another PR's CI | A CI queue is not a lock; waiting puts every branch behind one | Idle hours while another branch could have run | `ci.yaml`, `codeql.yml`: runs group by PR number, so lanes do not queue behind each other |
| 4 | CI verifies the work, not the agent's own claim | A claim cannot be checked; a check run can | A red lane found after merge | `.github/AGENTS.md` § Lessons learned: a 429 body read as a real count, and a ruleset rule reported live when Settings showed it off (2026-12-19) |
| 5 | Report the head sha and the status of each lane, not prose | "CI green" hides which lane failed and cannot be re-checked | The reviewer re-runs everything | `.github/AGENTS.md`: bot-proposed check names that match no check run |
| 6 | A UI change without visual proof in the PR body is not done | A reviewer cannot see pixels from a description | A review on a guess, and a re-do after merge | `PULL_REQUEST_TEMPLATE.md` § How it works |

## Exceptions

- **A gate a fork cannot satisfy is a decision, not a workaround.**
  `scripts/ci/catalog_trusted_tier_approval.py` accepts only two upstream accounts as approvers, so a
  fork PR that grants a trusted tier cannot pass without an approval from one of them. Abelion decides
  what happens to that PR; do not weaken the gate.
- **Handing a branch over.** Say so on the PR and stop pushing. The next writer takes the head you
  reported, and reports its own.
