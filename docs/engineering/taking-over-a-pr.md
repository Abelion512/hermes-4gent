# Taking over a PR

Before touching a PR, read AGENTS.md, CONTRIBUTING.md, and the PR's full context: body, every review
thread, every check, the head branch, and who owns that branch. Then classify it:

- Content already in upstream main: close with evidence (file, line, commit). Do not merge.
- Head sits in someone else's fork, or it ports an upstream PR: bring it in as a stacked branch.
  Never rewrite someone else's commit.
- Ours and only red: fix it.

**Stacked work**

- Cherry-pick only the commits you need. The author field stays theirs; the committer becomes ours.
  Never amend or rebase someone else's commit to change who wrote it.
- If the whole branch is wanted, branch from their head instead of cherry-picking.
- If the original author is outside the four known accounts (Abelion512, belbelion, abeliondev,
  Ch4oyue) and is not an upstream contributor, open the result as a draft PR.

**Reconcile and sync PRs are the exception.** A reconcile or sync PR carries many upstream authors
at once, often twenty or more. Do not apply the four-account rule or the draft rule to them, do not
rewrite their commits, and do not list the authors one by one: report one summary line with the
count instead. Identify them by title or branch naming (upstream, sync, reconcile) or by a head that
sits on top of upstream main.

Reconcile and sync PRs must also preserve upstream commit SHAs. Merge or fast-forward from upstream;
never cherry-pick or rebase an upstream commit. GitHub computes ahead/behind from ancestry, not file
content, so a rewritten upstream commit leaves the original counted as missing and the fork keeps
reporting hundreds of commits behind even when the content is identical.

Stacking priority: when a branch cannot be merged as-is and needs a reconcile, stack our commits on
top of the original author's commit instead of reimplementing it. teknium1 and upstream Collaborators
come first: their commits are the ones worth stacking on, and they must never be rewritten,
replaced, or reimplemented from scratch. Then the four known accounts, then upstream contributors.

- State in the PR body what came from them and what is ours. Never claim their lines as ours.

**Fixing**

- A red required check caused by the PR must be fixed. A red check already red on main is not this
  PR's problem: prove it by running the same job on main and say so.
- Resolve every review thread: fix valid findings, decline invalid ones with a reason, then resolve.
- A finding that is a literal code change on a line in the diff goes in as an inline suggestion.
  Otherwise give exact line numbers.

**Limits**

- Never merge. Never force-push without the owner's explicit approval. Never rewrite history that is
  not ours.
- One branch, one writer. If another agent is already on the branch, stop and report.
- Do not push twice for the same reason; every push re-runs CI.
