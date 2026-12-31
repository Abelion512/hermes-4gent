# The three sections every PR body carries

The owner reads a pull request as a picture, not as prose. A body that only holds sentences is a
pull request he cannot review, so every body carries three sections, in this order, all of them in
the body and never in a comment. The PR template (`.github/PULL_REQUEST_TEMPLATE.md`) repeats the
short form of this page where the author actually works.

| Section | When it is required | What it holds |
|---|---|---|
| `## Infografis

Every PR body carries the generator's output. It is the summary the owner reads instead of the diff,
so it has a fixed shape: a verdict badge, one bold impact line, one line saying what has to happen
before merge, numbered findings with a P1/P2/P3 chip (only when there are findings), three short
summary points, a FLOWCHART of how the change makes something flow afterwards, and the last commit
reviewed.

```
python scripts/ci/pr_infographic.py --schema > fakta.json
python scripts/ci/pr_infographic.py --facts fakta.json --out pr-<number>.png
```

The verdict is `MERGE` or `JANGAN MERGE`, nothing else: what is still missing is the `before_merge`
line, not a longer verdict. Every string is a short label — six words for a label, four for a flow
node — and the generator refuses a sentence, a flow edge that joins an unknown node, a finding chip
outside P1/P2/P3, and more than three summary points.

The flow comes from the change this PR actually makes, node by node, edge by edge. When the diff
does not show the flow, the top node says so ("alur tidak terbaca dari diff"): a made-up pipeline is
worse than an honest gap.

Rules for how it looks:

- Black and white. One accent colour, spent on the verdict badge.
- No gradients, shadows, stacked borders, decorative icons or emoji.
- Bahasa Indonesia in business words: say what a person sees, not the name of the variable.
- Short lines that read on a phone screen; numbers only from the PR itself.

A change that has a shape of its own (a map, a dialog, a theme) may also carry SEBELUM / SESUDAH
panels holding real crops of the app; a panel without a real crop says inside it that it is drawn,
never passing for a screenshot.

The image lives in the PR body, uploaded there (GitHub's own attachment URL). It is never committed:
`scripts/ci/check_infographic_images.py` fails the build on a tracked infographic image.

## Screenshot` | a PR that changes something a person can see | a full-page shot of the running app with this PR's change open |
| `## Evidence` | every PR | every test and check that ran on this PR's head commit, with its result |

## Infografis

One image, not a screenshot of the app and not a hand-drawn picture. It has to answer, without any
other text beside it: what changed, who or what it reaches, what the risk is, and the verdict.

```
python scripts/ci/pr_infographic.py --schema                      # the fact file's shape
python scripts/ci/pr_infographic.py --facts pr-79.json --out pr-79.png
```

The fact file carries the PR's own facts: `verdict` (`MERGE`, `JANGAN MERGE` or `BUTUH ...`),
`changed`, `affects`, `risk`, `evidence`, plus the PR number and head commit. The generator refuses
a missing verdict, a verdict outside those three shapes, a missing section, and a line too long to
read on a phone, because an image built from those is plausible and wrong.

Rules for what the image says and how it looks:

- Black and white. One accent colour, spent on the verdict alone.
- Verdict first, one line, the largest type in the image.
- No gradients, shadows, stacked borders, decorative icons or emoji.
- Bahasa Indonesia in business words: say what a person sees, not the name of the variable.
- Short lines that read on a phone screen; numbers only from the PR itself.

The image lives in the PR body, uploaded there (GitHub's own attachment URL). It is never committed:
`scripts/ci/check_infographic_images.py` fails the build on a tracked infographic image.

## Screenshot

Required only when the PR changes a surface a person can see: a full-page shot of the application
really running, with this PR's change open, not a mock and not a component page.

A PR with no visible surface (script, CI, data, configuration) replaces the screenshot with the log
or the test output that shows the change working, plus one line saying why there is no screenshot.
Never force a screenshot onto a PR that has no screen.

## Evidence

Every test and check that ran, on the head commit of this PR: its name and whether it passed. A
failure is written as a failure, with the log excerpt that shows it. Leaving a failure out of the
body is the one thing that makes the other two sections worthless.
