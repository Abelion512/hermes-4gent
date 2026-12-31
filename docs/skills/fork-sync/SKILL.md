# How the fork syncs with upstream

Read this before you merge upstream into this fork, or before you touch anything after a compare of `main` to the fork.

## The rule

When he asks to merge, or to "bereskan" a compare of `main` against the fork, the work is **one reconcile PR that only moves the fork up to upstream**.

- Fork fixes are **not** mixed into it. A fork fix that is still wanted goes in its own PR, before or after.
- Never open a PR to `NousResearch/hermes-agent`. Upstream owns its own code.
- Never rewrite an upstream commit. A merge commit carries every upstream author and SHA; squashing or re-authoring leaves GitHub reporting the fork as behind.

## How a reconcile is built

1. Measure first: commits behind and ahead, files changed on both sides, and whether a reconcile PR is already open. Report those numbers before changing anything.
2. Branch off `main`, never work on `main` itself. Merge `upstream/main` into that branch.
3. Resolve a conflict toward upstream wherever upstream solved the same problem. Keep a fork-only decision (its runner labels, its CI gating) only where upstream did not solve the same thing.
4. Never patch upstream code inside the reconcile PR because a check is red. Record the red check and fix it in its own PR.
5. Run the guards and the suites the change touches, then hand the PR over ready to merge. Merging is his.

## Known friction

`scripts/ci/catalog_changed_entries.py` refuses any PR that touches `plugin-catalog/**` along with other files, so every reconcile PR trips it. That is expected for a merge-shaped PR, not a code failure.
