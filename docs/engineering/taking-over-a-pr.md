# Taking over a PR

Before touching a PR, read AGENTS.md, CONTRIBUTING.md, and the PR's full context: body, every review
thread, every check, the head branch, and who owns that branch. Then classify it:

- Content already in upstream main: close with evidence (file, line, commit). Do not merge.
- Head sits in someone else's fork, or it ports an upstream PR: bring it in as a stacked branch.
  Never rewrite someone else's commit.
- Ours and only red: fix it.

**Stacked work**

- Take the whole branch, every commit in it, and merge it with a merge commit: the authors and the
  SHAs stay theirs. Forbidden for upstream work: cherry-picking a few commits out of the branch,
  cherry-picking its commits one by one, and squashing or rebasing the branch. Never amend someone
  else's commit or change who wrote it. A cherry-pick makes a copy with a new SHA, so the original
  never becomes an ancestor and the compare keeps counting it as missing: the content being there is
  not evidence, the SHA is.
- Name the branch after the upstream branch it carries, so the commit-author gate can find the SHA
  in an upstream ref.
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

**What the author check reads.** `scripts/ci/check_commit_provenance.py` runs in repository guards
on every pull request and fails the one claim shape that hides a rewrite: an `Original-Author:` or
`Upstream-Commit:` trailer that does not match the commit's own author, or an `Upstream-PR:` that
names no commit to check. A `cherry picked from` line must carry the same author as the commit it
sits in when this repository has that commit; one it does not have is reported in the log, not
failed. A commit that claims nothing is never judged.

**Fixing**

- A red required check caused by the PR must be fixed. A red check already red on main is not this
  PR's problem: prove it by running the same job on main and say so.
- Resolve every review thread: fix valid findings, decline invalid ones with a reason, then resolve.
- A finding that is a literal code change on a line in the diff goes in as an inline suggestion.
  Otherwise give exact line numbers.

**Runs**

- Push and open the PR with a personal token. `GITHUB_TOKEN` and App tokens do not trigger
  `pull_request`, so no run starts and every required check sits at "Expected".
- A branch that conflicts with its base gets no run at all: GitHub builds no merge ref for it.
  Make the branch mergeable first; reopening the PR does not help.
- Before reporting a PR as waiting on checks, confirm a run exists for the head SHA. Eight
  "Expected" checks with no run behind them is not a queue, it is a missing run.

**Limits**

- Never merge. Never force-push without the owner's explicit approval. Never rewrite history that is
  not ours.
- One branch, one writer. If another agent is already on the branch, stop and report.
- Do not push twice for the same reason; every push re-runs CI.
