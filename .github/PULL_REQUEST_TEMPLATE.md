<!--
  Standard PR body. The opening "In plain words" paragraph and closing infographic are required.
  Every other section is optional: keep only sections that add useful information, and fill them in.

  Keep the section order below. Remove unused sections instead of leaving them empty. Write all new
  PR body prose, tables, and captions in English, including inside the required sections.

  This is the complete section catalog. Frequency and examples are documented in
  docs/engineering/pr-body.md. The infographic specification is solely
  docs/skills/pr-poster/SKILL.md.
-->

**In plain words:** What readers see before and after this change, who it affects, and what stays the
same. Use everyday language, not function names.

## Fixes #N / Part of #N

- Issue this PR closes or relates to. Remove this section if there is no issue.

## Cause

- The root cause that is not clear from the diff: what was wrong for users and why this fix was chosen.

## What changed

- One line per change, in everyday language. A file name may appear at the end as a reference, not as
  the explanation.

## Before and after

| Area | base | this PR |
|---|---|---|
| file, component, selector, or command | previous value | new value |

Compare the visible state before and after. Required when the change is visible (UI, template, page,
terminal output). If nothing is visible, remove this section or explain briefly why there is no
visible change.

| base | this PR |
|---|---|
| previous state | new state |

## Evidence / live repro

- Evidence from a system that was actually run: command output, a log excerpt, or steps another reader
  can repeat.

## Screenshots

- Screenshots of visible changes. Remove this section if there is nothing to capture.

## Tests

- What the tests prove, in everyday language. A test file may be named once in parentheses. Do not
  use a test function name as the explanation.

## Decision

- A design choice made in this PR and why, one line per choice.

## Review

- Relevant review notes: who should look, what findings were closed, and how.

## Credit

- Work from others used in this PR, or another PR that must land first.

## Not covered

- Honest limits: what was not run, what was left unchanged, and what still depends on something else.

## How it works

- A short explanation of the flow when it is not clear from the diff.

## Related

- Related PRs, issues, or documents.

## Infographic

One image following `docs/skills/pr-poster/SKILL.md`, uploaded as an attachment in the PR body. Link the uploaded image here. Under it, include exactly one line: `digambar untuk head <short-sha>`. Do not commit the poster image to the repository.

## Legacy sections (do not use)

These sections appeared in an older template. They are listed only to help agents recognize them in
older PRs. The gate does not check this block.

- **Summary**: used through October 2026; unused since then.
- **Checklist**: 8 of 1,600 bodies (0.5%), from the older template.
