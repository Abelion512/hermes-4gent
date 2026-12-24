# Who may author a commit, in four ranks

The commit-identity gate (`.github/workflows/commit-identity.yml`) asks one question per commit:
whose commit is this? The answer is a rank, and the rank decides whether the commit may land here.

This page is the reference for those ranks: who is in each one, which file or API field says so, and
which cases the gate currently gets wrong. The gate reads the names from
`scripts/ci/commit_author_ranks.json`; a name that is not in that file, and not one of the four
accounts, is a rank 4 commit and has to prove itself against upstream's refs.

Every name below has a source that can be checked from this fork. Names are never added from memory.

## Rank 1 and rank 2: upstream's own people

Rank 1 is upstream's owner and its organisation's members, rank 2 its outside collaborators. Both
pass without a ref check: a commit they wrote is upstream's work, whoever carried it here.

**The source is GitHub's `author_association`**, the field every pull request carries: `OWNER` and
`MEMBER` are rank 1, `COLLABORATOR` is rank 2, `CONTRIBUTOR` and `NONE` are rank 4.

It is read from the newest pull request that person opened in upstream:
`GET /search/issues?q=repo:NousResearch/hermes-agent is:pr author:<login>`, newest first, one call per
login. Two other paths were tried and do not work, which is why this one is used:

- the commit object has no `author_association` field at all (`GET /repos/NousResearch/hermes-agent/commits/<sha>`
  returns it without one);
- `GET /repos/NousResearch/hermes-agent/collaborators` answers **403** to a fork's token, and
  `GET /orgs/NousResearch/teams/hermes-agent-core/members` answers **404**.

The API is one source; the page is the other, and they are checked against each other. Read in a
browser on 2026-12-21, the badge GitHub renders next to the author, beside what the API reports for the
same person:

| upstream PR | author | badge on the page | `author_association` from the API | agree? |
| --- | --- | --- | --- | --- |
| [#174062](https://github.com/NousResearch/hermes-agent/pull/174062) | `teknium1` | Collaborator | `COLLABORATOR` | yes |
| [#174056](https://github.com/NousResearch/hermes-agent/pull/174056) | `kshitijk4poor` | Contributor | `CONTRIBUTOR` | yes |
| [#160689](https://github.com/NousResearch/hermes-agent/pull/160689) | `cestercian` | *no badge at all* | `NONE` | yes: GitHub renders `NONE` as nothing |

No "beda sumber" to report: the two agree on all three. The one thing the page shows that the API's
word hides is that `NONE` is silent on screen, so "no badge" must not be read as "not a contributor".

Further values read from the API alone, not yet seen on a page: `BearHuddleston` `COLLABORATOR`,
`ghgoodreau` `COLLABORATOR`.

The resulting ranks:

| login | `author_association` | rank |
| --- | --- | --- |
| `teknium1` | `COLLABORATOR` | 2 |
| `BearHuddleston` | `COLLABORATOR` | 2 |
| `ghgoodreau` | `COLLABORATOR` | 2 |
| `kshitijk4poor` | `CONTRIBUTOR` | 4, and passes because his commits are upstream's own |
| `cestercian` | `NONE` | 4, same |

Rank 1 is confirmed the way the user described it: `teknium1` commits as
`127238744+teknium1@users.noreply.github.com` (`.mailmap`, and the commit API), and the PR pages above
carry that same login as the author.

Two things follow from that table, and both are deliberate:

- `kshitijk4poor` writes upstream's `main` yet reads `CONTRIBUTOR`. The association is about pull
  request permissions, not about who lands commits, so rank 4's SHA rule is what carries him: his
  commits are in upstream's refs.
- A person who never opened a pull request upstream has no association to read at all. They are
  rank 4 too, and their SHA decides. Nobody is assumed to be upstream's own because they look like it.

The list is not written down anywhere as truth: no maintainer names, no commit counts.
`scripts/ci/commit_author_ranks.json` holds only the four accounts and the bot exceptions, because
those are the only parts that cannot be read live. Association answers are cached **for one run only**,
in memory, with no file and no expiry to get stale: every job asks GitHub again.

### The default is fail-closed

Anyone whose rank cannot be established is a rank 4 commit, and a rank 4 commit passes only when
upstream's refs contain its SHA. An unreadable association, a login with no pull request upstream, an
API that answers 403: all of them fall to that rule rather than to a pass.

The trade is deliberate. Guessing towards rank 4 can only produce a false red, which someone reads and
fixes. Guessing towards "upstream's own" lets a copy through, which nobody notices. `test_rank_4_an_unknown_author_with_no_upstream_commit_is_red`
holds the gate to that: an author nobody can place, and a SHA upstream does not have, is red.

## Rank 3: the four accounts

These may author anything here. They are the user's own accounts, confirmed by him on 2026-12-15 as
the allow-list, and they are the same four in AGENTS.md ("Commit identity").

| login | email | source |
| --- | --- | --- |
| `Abelion512` | `agen.salva@gmail.com` | user-stated allow-list; `scripts/ci/commit_author_ranks.json` (`rank3_accounts`) |
| `belbelion` | `chrysler2530@gmail.com` | user-stated allow-list; `scripts/ci/commit_author_ranks.json` (`rank3_accounts`) |
| `abeliondev` | `ihsanuddin20250200128@sibermu.ac.id` | user-stated allow-list; `scripts/ci/commit_author_ranks.json` (`rank3_accounts`) |
| `Ch4oyue` | `ihsanuddin151@sma.belajar.id` | user-stated allow-list; `scripts/ci/commit_author_ranks.json` (`rank3_accounts`) |

Aliases that resolve to `Abelion512` for the gate, all listed in `scripts/ci/commit_author_ranks.json` (`rank3_aliases`):
`dev@abelion.dev`, `abelion512@users.noreply.github.com`, `206803862+Abelion512@users.noreply.github.com`.

The platform's own identity is not one of them. `agent@instinct.com`, `agent@instinct.local` and
`instinct@local` are listed under `denied_identities`, and the script reads that list before any rank,
for the author and the committer both. They were aliases until 2026-12-24, which is how two commits
written as `Instinct Agent <agent@instinct.com>` passed this gate; the deny list wins over an alias,
so adding one back cannot reopen it. `test_the_denied_identity_wins_over_an_alias` holds that.

Not one of the four: the GitHub account `abelion`. The user has said it is not his (2026-11-18), and
a commit authored under it is a rank 4 commit like any other stranger's.

## Rank 4: upstream's other contributors

Everyone else who wrote something upstream. Their commits pass only when upstream really has them:
the commit's own SHA is in upstream's `main`, or in the upstream branch this pull request took. Fork
branches are named after what they carry, so the branch is matched after the fork's prefixes
(`upstream/`, `port/`, `cherry/`, `cherry-pick/`, `reconcile/`, `sync/`, `merge/`) and verbs
(`merge-`, `port-`, …) are stripped, and by its last path segment against upstream's branch list. A
name never decides on its own: the SHA has to be in the ref that name resolved to.

A rank 4 commit whose SHA upstream does not contain is a violation, and so is anyone outside all
four ranks.

## The four identities that are never a person choosing a name

| identity | why it passes | value |
| --- | --- | --- |
| GitHub's web-flow committer | what the web editor and the merge button sign a commit with | `GitHub <noreply@github.com>` |
| dependabot | a dependency bot, named one by one, never a `*[bot]` pattern | `dependabot[bot] <49699333+dependabot[bot]@users.noreply.github.com>` |
| github-actions | the same | `github-actions[bot] <41898282+github-actions[bot]@users.noreply.github.com>` |
| renovate | the same | `renovate[bot] <29139614+renovate[bot]@users.noreply.github.com>` |

Source: `.github/workflows/commit-identity.yml` (the `bots` map and the web-flow rule), with the
noreply ids taken from each account's own `GET /users/<login>` id.

## Audit: what the gate gets wrong today

| case | today | should be | why |
| --- | --- | --- | --- |
| #475: a fork branch named `upstream/merge-responses-quota-deadlines` carrying upstream's `fix/responses-quota-deadlines` whole | 76 identity fields red | green | two faults: the gate asked upstream for a branch with the fork's name and compared only against upstream's `main`, and it had no rank above the four accounts, so `teknium1`'s commits (`COLLABORATOR`, rank 2) were judged as strangers |
| #471: two commits authored by `teknium1` (rank 2) with `cherry picked from` trailers, committer `Abelion512` | red | green | rank 2 passes without a ref check; a copy has a new SHA, so the ref check could never pass it. Whether the copy was the right way to bring the work is a separate question, answered by `check_commit_provenance.py` and `check_upstream_merge_method.py`, not by this gate |
| a commit authored `Abelion512 <agen.salva@gmail.com>` whose content is upstream's commit, with a `cherry picked from` trailer naming it | green | red | the four accounts pass on identity alone, so nothing looked at the claim. The trailer says the content is upstream's while the commit is not |
| a commit authored by an upstream contributor whose SHA upstream contains, on a differently named fork branch | red | green | same branch-name bug as #475; the SHA was in upstream's refs, the gate never fetched them |
| a commit authored `Someone <someone@example.com>` with a SHA upstream does not have | red | red | not one of the four accounts, and not upstream's |
| a commit with committer `GitHub <noreply@github.com>` | green | green | GitHub's own signature, not a chosen identity |
| an unlabelled copy: a rank 3 account commits upstream's content with no trailer at all | green | red, ideally | not detectable cheaply: it needs a patch-id comparison against upstream's blobs, which this job cannot fetch in a minute. Recorded here as a known gap rather than claimed as covered |

## Copying upstream's content without saying so

A rank 3 commit that carries no trailer has made no claim to check, so the gate compares content
instead, without downloading a blob: GitHub returns a commit's per-file diff in `files[].patch`, and
the lines a commit adds are what identify it.

- **What is compared.** For a rank 3 commit, the added lines of each file it touches, whitespace
  normalized and whitespace-only lines dropped, against the added lines the same file has in an
  upstream commit.
- **When it is a copy.** At least `COPY_THRESHOLD = 0.8` of the commit's own added lines appear in the
  upstream commit's, over at least `MIN_ADDED_LINES = 5` lines. A one-line change that happens to
  match is never judged.
- **Which upstream commits.** Only those touching the same files, inside `WINDOW_DAYS = 90`, at most
  `MAX_FILES = 5` files and `MAX_CANDIDATES = 10` candidates, newest first, from
  `GET /repos/NousResearch/hermes-agent/commits?path=...&since=...`.
- **What a hit means.** Red, naming the upstream commit, its author, the file, and how much of the
  content matched.
- **What a miss means.** Nothing was found among the candidates. It is **not** proof that no copy
  exists anywhere in upstream's history: this is candidate-based detection, not a search of every
  commit.
- **What a skipped check means.** If the API refuses a read (rate limit, permissions), the job prints
  a notice naming what could not be read and carries on. It never turns a failed read into a silent
  pass, and it never turns it into a failure either: the identity verdict is about identity.

The thresholds and caps are constants at the top of `scripts/ci/copy_detection.py`; the tests are in
`tests/ci/test_copy_detection.py`, built on the real commit this fork got wrong
(`9b79bda4bd`, Cestercian, kept as `tests/ci/fixtures/upstream-cestercian-9b79bda4bd.json`).

## Where this is enforced

- `.github/workflows/commit-identity.yml` — the job, the API reads, and the report.
- `scripts/ci/upstream_identity.py` — the decision, with the tests.
- `scripts/ci/commit_author_ranks.json` — the names this page documents, in the form the gate reads.
- `tests/ci/test_upstream_identity.py` — one test per rank, the negative case, the fail-closed
  default, and the branch-name matching.
- `scripts/ci/copy_detection.py` — the copy check, with `tests/ci/test_copy_detection.py`.
