# Pull request body

Use `.github/PULL_REQUEST_TEMPLATE.md` as the current body structure. The checker is
`scripts/ci/check_pr_body.py`. Use `docs/skills/pr-poster/SKILL.md` as the sole current infographic
specification and visual reference.

## Section order

`In plain words` must be first and `Infographic` must be last. The other sections are optional;
include only those that add useful context and preserve this order.

| # | Section | Required | What belongs here |
|---|---|---|---|
| 1 | `**In plain words:**` | Yes | What changed for readers, who is affected, and what stays the same |
| 2 | `## Fixes #N / Part of #N` | No | The issue closed or related to this PR |
| 3 | `## Cause` | No | Root cause not apparent from the diff and why this fix was chosen |
| 4 | `## What changed` | No | One plain-language line per change, with paths only as references |
| 5 | `## Before and after` | No | A comparison table; include it for visible changes |
| 6 | `## Evidence / live repro` | No | Reproducible steps, command output, or logs from a system actually run |
| 7 | `## Screenshots` | No | Screenshots for visible changes |
| 8 | `## Tests` | No | What the tests prove, with a test file named once if useful |
| 9 | `## Decision` | No | Design choices and reasons |
| 10 | `## Review` | No | Relevant reviewers and findings addressed |
| 11 | `## Credit` | No | Work from others used or dependencies on another PR |
| 12 | `## Not covered` | No | Honest limits and what remains untested or unchanged |
| 13 | `## How it works` | No | A short flow explanation not apparent from the diff |
| 14 | `## Related` | No | Related PRs, issues, or documents |
| 15 | `## Infographic` | Yes | One body-attached image that follows the poster skill and its required head line |

A short PR may contain only `In plain words` and `Infographic`. Remove unused sections instead of
leaving empty headings or placeholders. Write all new body prose, tables, and captions in English;
retain the exact required `digambar untuk head <short-sha>` line under the body-attached image. Upload
one poster directly in the GitHub PR body and use its returned attachment URL; never commit the poster
binary.

## Style

Keep each section concise, with one idea per sentence. Replace long prose with short bullets. Use
plain language; paths, commands, SHAs, and check names may retain their literal form. The template
is authoritative for the current section order and fill-in prompts.

## Historical notes

The statistics and upstream examples in the former body guide were observations about a sample, not
requirements for a PR body. The obsolete infographic rules live in historical documents under
`docs/engineering/`; they do not override `docs/skills/pr-poster/SKILL.md`.
