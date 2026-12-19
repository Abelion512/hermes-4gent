---
sidebar_position: 12
title: "Upstream Authorship and Ports"
description: "How an upstream commit enters the fork, what a port may carry, and when to close a port instead of rebuilding it"
---

# Upstream Authorship and Ports

- **Upstream commits are never rewritten.** They enter the fork only as the original commit, a merge
  or `merge -s ours <sha>` as a second parent, with the author and committer untouched.
- **Our changes are separate commits on top**, authored `Abelion512 <agen.salva@gmail.com>`. A commit
  that re-authors upstream work must not be created.
- **Check for a salvage first.** Before porting anything, check whether it already landed in `main`
  through a salvage commit; if it did, close the PR instead of rebuilding it.
- **An open upstream PR means a draft.** A port whose upstream PR is still open is opened as a draft
  and waits for upstream to merge.
- **Guards police only our own commits.** Author checks and repository guards police only commits we
  wrote; commits that arrived from outside are kept as-is and are not blockers.
- **Reconcile PRs** use branch `upstream/reconcile-<yyyy-mm-dd>` and a title opening
  "merge upstream main into fork main", so the merge-method detector reads mergecom.
