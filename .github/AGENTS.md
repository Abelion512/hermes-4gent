# .github/ - CI and workflow rules

Area file for work under `.github/` (workflows, CODEOWNERS, labeler, dependabot).
The root `AGENTS.md` hub is at its 12,100-char cap, so CI lessons live here; the loader
picks this file up automatically when you work in this directory.

## Lessons learned

Verified during the 2026-11-30 Actions security hardening (PR #41) and the labeler/CI
work around it. Add future retrospective findings here.

- **Batch fixes into one push per PR.** Every push restarts the full CodeQL run
  (~21 min on this fork's queue) plus the whole CI matrix. Collect all review fixes,
  then push once.
- **Take required check names from `GET /commits/<sha>/check-runs`, never from
  review-bot suggestions.** Bot-proposed names like `OSV-Scanner / Scan lockfiles` or
  `Tests / Run tests (1/3)` match no check run in this repo; the real names are
  `Scan lockfiles / osv-scan`, `Python tests / Run tests (1/3)`, etc. A required name
  that matches nothing makes the auto-merge gate unsatisfiable.
- **Verify pinned action SHAs against the real tag commit.** A supplied pin labelled
  `# v7.0.1` turned out to be an untagged main commit; `git/refs/tags/v7.0.1` gives the
  true SHA. Pin to the tag's commit and keep the version comment honest.
- **Re-fetch before quoting counts when rate-limited.** A 429 body once read as
  "10 workflows without top-level permissions"; the real number was 3. A short fetch is
  not a successful fetch - check the payload before drawing conclusions.
- **CodeQL scope is not reduced.** Tests and evals stay scanned; never narrow paths or
  drop languages to get a green run. Weakening a guard to pass CI is rejected even when
  well-built.
- **Check the ruleset before blaming it (2026-12-19).** The bullet below described the "Require code scanning results" rule. It is off: Settings > Rulesets on 2026-12-19 shows that rule unchecked, "Require code quality results" checked (and Code Quality is not enabled, so it has no effect), and no `Analyze` check among the required status checks. A "still expecting N results" message from an old run is therefore history, not a live gate; re-read the ruleset instead of assuming it.
- **A CodeQL language runs only when the diff touches it (2026-12-19).** `codeql.yml` classifies the changed files with `.github/actions/detect-changes` and runs a language only for its own lane; the scan body is `codeql-scan.yml`, called once per language. All eight configurations stay in the workflow - no category, path or query is removed - and a push to main, a dispatch and a canary run scan all eight. The gate fails open: a detect job that failed or was cancelled, a diff the classifier could not read, a file list at GitHub's 300-file compare cap, or a canary run runs every configuration. A gate that reads a lane must also read `needs.detect.result` and `needs.detect.outputs.known`; without them a failed detect is a silently skipped scan.
- **A code-scanning rule needs analyses for the head commit, and a scope change makes old runs useless.** This ruleset kept reporting "Code scanning is still expecting 2 results from CodeQL for <sha>" for a head whose CodeQL run had succeeded with six languages: the workflow had since grown to eight (`actions`, `c-cpp`, `csharp`, `javascript-typescript`, `python`, `rust`, `rust-macos`, `rust-windows`), so the old run could never satisfy the rule. A fresh push that runs the current workflow is the fix; `--admin` does not bypass a ruleset, and narrowing the scanned scope is not a fix either.
