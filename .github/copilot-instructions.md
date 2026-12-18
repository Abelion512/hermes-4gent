# Copilot instructions for this repository

## Pull request titles

Every PR title is a Conventional Commit:

```
<type>(<scope>): <subject>
```

- `type` is one of `feat`, `fix`, `docs`, `style`, `refactor`, `perf`, `test`, `build`, `ci`,
  `chore`, `revert`.
- `scope` is optional, lowercase, and names the area the diff actually touches: `gateway`,
  `desktop`, `webapp`, `cli`, `cron`, `tools`, `ci`, `docs`, and so on.
- `subject` is imperative, has no trailing period, and says what changed in one line. Write
  it in lowercase except for proper nouns and acronyms, such as `Copilot`, `GitHub`,
  `WhatsApp`, `macOS`, `Python`, `Hermes`, or `API`. Keep the whole title under 72
  characters.

Take the type from the change, not from the branch name:

| the diff | type |
|---|---|
| adds behaviour a user can see | `feat` |
| fixes broken behaviour | `fix` |
| only docs or markdown outside `.github/` | `docs` |
| only tests | `test` |
| only `.github/` or `.circleci/`, including the markdown there | `ci` |
| only dependency manifests and lockfiles | `chore` |
| restructures code with no behaviour change | `refactor` |
| only formatting, no behaviour change | `style` |
| only the build system or build scripts | `build` |
| reverts an earlier commit | `revert` |

A markdown-only change inside `.github/` is `ci`, not `docs`: that file is workflow
configuration, not documentation. The `.github/` row wins over the docs row whenever both
match.

For `revert`, title it `revert: "<original subject>"` and put `This reverts commit <sha>.`
in the body, so the reverted commit stays linked.

Do not:

- name one file or one commit of a larger change;
- write a vague summary ("Enhance X and improve Y", "Update various things", "Fix issues",
  "Enhance workflows with new features, fixes, and documentation");
- title a PR after its branch ("Feat/routine on return") or leave the branch name as the
  title.

If a change spans unrelated things, split the PR instead of writing a title that covers
none of them.

A PR created solely to import an upstream ref into this fork — the reconcile PR, defined by
that provenance and not by who owns the head branch — is titled:

```
chore: merge upstream <branch> into <base>
```

Always keep both sides, even when both are named `main`: write
`chore: merge upstream main into fork main`. This is the only form; do not use a
`Reconcile:` title prefix.

A cross-repo PR from a fork that is not upstream is that contributor's contribution: keep
their title, never rewrite it to the upstream form.

## Pull request body

Fill the repository template and keep the sections that apply.

- **What does this PR do?** One short paragraph: the problem, the approach, and what a
  reviewer should keep in mind while reading the diff.
- **Why merge this**: required. Name what breaks or stays missing without the PR, who is hit
  by it, and what changes for them after the merge. No generic claims, no restating the diff.
- **Related Issue**: `Fixes #<n>` when an issue exists.
- **Type of Change**: tick exactly one box.
- **Changes Made**: one line per area, with file paths and the reason. Not a diff dump.
- **How to Test**: the commands you ran and their result, and plainly what you did not cover.
- **How it works**: one real image (screenshot or diagram). Never paste a Mermaid block,
  even though GitHub can render one: attach the rendered image and keep the editable source
  in the repo next to it.
- **Checklist**: tick only what you actually did.

Never claim a check you did not run, and never describe behaviour the diff does not have.

## Commits

Conventional Commits, one commit per complete change. No per-file commits, no per-edit
commits, no history rewrites without asking.
