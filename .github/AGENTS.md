# Pull request guidance

Every pull request opened or edited by any agent in this repository must follow the current `.github/PULL_REQUEST_TEMPLATE.md`. Read it before drafting the body. Keep every section written for a new pull request in English, including prose, tables, and image captions. The required headings are `In plain words` first and `Infographic` last; use only the other sections that add useful information and keep their listed order. The body checker is `scripts/ci/check_pr_body.py`.

Every PR must include one infographic made according to `docs/skills/pr-poster/SKILL.md`. That skill is the sole current poster specification and includes the measured geometry and canonical reference image. Reject a poster made from another source or one that misses the measured specification; do not substitute another infographic or copy the old renderer's output. The old generator and its test were removed. Do not recreate them or add a competing spec.

Commit the documentation changes only. Every PR poster must be uploaded as an image attachment in the GitHub PR body, then linked in `## Infographic`; never commit the poster binary. Do not open a PR until the poster is attached and passes the skill's checks. Put exactly `digambar untuk head <short-sha>` under the image, matching the PR head. Preserve that required Indonesian line; all other new body prose and captions are English.

Use the template's descriptions and `docs/engineering/pr-body.md` for the body structure. Historical infographic research in `docs/engineering/pr-infographic-reference.md` and `docs/engineering/pr-infographic-spec.md` is not an active standard; follow the poster skill instead. Do not change the `#101` infographic gate as part of poster work.

## Review comments

Post a review on the pull request instead of one comment on the conversation: the findings belong
on the lines they are about. Each finding is an inline review comment carrying a `suggestion` block
whenever the fix is a code edit, so the author applies it in one click. A missing test goes on the
changed line it covers. A finding that truly has no line to anchor on (a design objection, a
duplicate pull request, a concern that spans several files, or a test that no changed line covers)
goes in the review's summary comment, and that comment says why it could not be inline.

Open with a verdict on the findings themselves, in one or two lines: how many need fixing, or that
there are none. Whether the pull request is ready to merge is not the reviewer's verdict; the
`stronsium` bot owns it. Then one line per finding, saying what is wrong and what it costs the
reader or the user. Name each finding; a count of them ("2 P2 findings") tells the author nothing.

Write review comments in Indonesian. Keep code, suggested diffs and code comments in English.

Do not add a status summary, a label report, a CI checklist or a merge-method suggestion. The
`stronsium` bot owns those on this repository's pull requests, and a second copy of them is noise.

A finding that is rejected is still answered, with the reason it does not hold. Silence on a finding
reads as agreement.
