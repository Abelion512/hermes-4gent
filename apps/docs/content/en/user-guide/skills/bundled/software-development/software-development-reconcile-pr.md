---
title: "Reconcile Pr — Reconcile open PRs with upstream without rewriting commits"
sidebar_label: "Reconcile Pr"
description: "Reconcile open PRs with upstream without rewriting commits"
---

<!-- This page is auto-generated from the skill's SKILL.md by apps/docs/scripts/generate-skill-docs.py. Edit the source SKILL.md, not this page. -->

# Reconcile Pr

Reconcile open PRs with upstream without rewriting commits.

## Skill metadata

| | |
|---|---|
| Source | Bundled (installed by default) |
| Path | `skills/software-development/reconcile-pr` |
| Version | `0.0.1` |
| Author | Abelion512 |
| License | MIT |
| Platforms | linux, macos, windows |
| Tags | `github`, `pull-requests`, `upstream`, `merge`, `reconcile` |
| Related skills | [`github`](../../bundled/software-development/software-development-github.md) |

## Reference: full SKILL.md

:::info
The following is the complete skill definition that Hermes loads when this skill is triggered. This is what the agent sees as instructions when the skill is active.
:::

# Reconcile a PR with upstream

Bring every open PR in this fork onto the latest upstream without rewriting anyone's commits.
One PR at a time, each one finished before the next starts.

## When to Use

- The user sends a PR link with "bereskan", "reconcile" or "sync", or a `/goal` that names a PR.
- A PR is conflicted with `main`, or behind upstream, and has to be brought up to date.
- A PR head has no CI run at all: a PR in conflict gets no `pull_request` run, so waiting is useless
  until the conflict is gone.

**Read this first.** Before running any command, your first reply is one sentence: you have read this
skill, and you will take care of the PR at the link the user sent, naming its number. Nothing starts
before that reply lands.

## 1. Set up the remotes once

Run every step in a POSIX shell: on Windows use Git Bash, because step 5 uses `comm` and process
substitution, which native cmd and PowerShell do not have.

```bash
git remote add upstream https://github.com/NousResearch/hermes-agent.git
git fetch upstream main
git fetch origin main
```

Skip the `add` when `upstream` already exists. The remotes are set up once per clone; the fetches
are not. Run both again before each PR's merge: a fetch taken for the first PR goes stale as soon as
anything lands, and step 5 would then compare against an old `upstream/main`.

## 2. Take the whole branch, never a selection

No cherry-pick, no "just these commits". The whole upstream branch arrives as it is. When a PR
carries upstream commits, their author and SHA stay intact, which is why this is a merge and never a
rebase. A rewritten commit gets a new SHA, and the upstream compare then counts the original as
missing from the fork forever.

## 3. Per PR, in this order

```bash
git fetch origin <branch-pr>   # the PR branch may exist only as a remote ref
git checkout <branch-pr>
git merge origin/main
git merge upstream/main
```

`origin/main` first, so the PR stops being conflicted and starts getting CI runs again; then
`upstream/main`, to bring it level with upstream.

Finish each merge before starting the next. A merge that conflicts leaves `MERGE_HEAD` set and the
next `git merge` refuses to start; step 4 applies once per merge, not once per PR.

## 4. Conflicts: one question per file

Ask who owns this code, and take that side whole:

- The content is upstream code: take the upstream side.
- The content is a fork feature: take the fork side.
- The consumer is a fork file and the provider is an upstream file: the provider follows upstream,
  the consumer follows the fork. This is the case that is most often resolved backwards.

Do not invent new behaviour to make two sides agree. When both sides are right and cannot be joined,
keep the fork, record it in the PR body as a fork-only deviation, and name the upstream commit it
came from.

## 5. Before pushing, prove nothing upstream was dropped

```bash
# 1. No upstream path may go missing. Diff the list against the deviations the fork keeps on purpose,
#    which live in docs/known-upstream-deviations.txt (sorted, one path per line).
comm -23 <(git ls-tree -r --name-only upstream/main) <(git ls-tree -r --name-only HEAD) \
  | diff docs/known-upstream-deviations.txt -
# 2. Every file you resolved still carries upstream's hunks.
git diff upstream/main...HEAD -- $(git diff --name-only --diff-filter=U 'HEAD^1' HEAD)
```

A missing path that is not in the deviations file is a dropped upstream file: fix it, do not push.

Check 2 is not optional. Check 1 compares paths, so it cannot see a file that is present but was
resolved to the fork side wholesale: the path survives, upstream's content inside it does not.
Diffing the resolved files against `upstream/main` is what catches that.

Keep the deviations file sorted and update it in the same PR that adds or removes a deviation. A
count cannot do this job: restoring one dropped path while dropping another leaves the count
unchanged.

## 6. Push only to the PR branch

Never push to `main`. Never force-push unless the user asked for it.

## 7. Report per PR

Number, head SHA before and after, how many upstream commits arrived, which files conflicted and how
each was settled, the result of the step 5 check, and the check status.

## Notes

- A PR whose head branch lives in another repository cannot be pushed to. Resolve that PR from a fork
  branch that carries the same upstream commits, and say so in the PR.
- A conflicted PR gets no CI run. Finish the conflict first, then wait for checks.
