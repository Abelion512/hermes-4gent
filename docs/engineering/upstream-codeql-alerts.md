# Static-analysis alerts inherited from upstream

Every alert below is on code that came from `NousResearch/hermes-agent` main at
`e74fcb0b` (merged here in `938038c0a`), not from a fork-side change. The merge
resolved conflicts without editing any of these lines.

This file exists because GitHub Issues is disabled in this repository: the PR threads
for each alert are answered with a pointer here and resolved, so the merge is not
blocked on inherited findings, and the record survives the merge.

The fix belongs upstream, not in a fork-side patch. This fork keeps upstream's code
verbatim during reconciliation so the next reconcile does not re-litigate the same
lines; once upstream fixes an alert, the next reconcile clears it here.

The CodeQL check stays red on this PR because of these alerts. It is red on inherited
code, not on the reconciliation itself. SonarCloud left the ruleset's code scanning tools
on 17 December 2026, so its findings below are kept as a record for upstream and no longer
gate a merge.

## CodeQL (4 alerts: 1 critical, 3 medium, 0 low)

| Where | Rule | Severity | Finding | Upstream commit that carries it |
|---|---|---|---|---|
| `hermes_cli/web_routers/files.py:639` | `py/full-ssrf` | critical | The full URL of this request depends on a user-provided value | `5bab28cfba fix(dashboard): enforce the media proxy size cap while reading` |
| `hermes_cli/dashboard_auth/request_utils.py:131` | `py/stack-trace-exposure` | medium | Stack trace information flows to a location that may be exposed to an external user | `dc7bd09033 fix(dashboard-auth): use the plain provider key for string enum identities` |
| `hermes_cli/dashboard_auth/cookies.py:94` | `py/cookie-injection` | medium | Cookie is constructed from a user-supplied input | `103d7ab443 fix(dashboard-auth): over HTTPS read only the cookie name the setter writes` |
| `hermes_cli/dashboard_auth/routes.py:330` | `py/url-redirection` | medium | Untrusted URL redirection depends on a user-provided value | `d29635d416 fix(dashboard-auth): keep the registry key through the whole sign-in and every recorded id` |

The fifth alert of that reconcile, `actions/untrusted-checkout/medium` at
`.github/workflows/install-e2e.yml:469` (#4322), was closed here rather than carried: #289
(`36f137df`) makes the `prepare-inputs` checkout take `${{ github.sha }}`, so that job never
hands a caller-supplied ref to `actions/checkout`. The file had already been changed fork-side
by #270 and #238, so it is the fork's line to fix, not upstream's.

The four `hermes_cli/` rows arrived with the `e74fcb0b` reconcile (`938038c0a`). They are
upstream's, not ours, and are deliberately not patched in the fork:

- `hermes_cli/dashboard_auth/request_utils.py`, `cookies.py` and `routes.py` are byte-identical
  to upstream at `e74fcb0b`. Any fork-side edit would be the first divergence in those files.
- `hermes_cli/web_routers/files.py` differs from upstream in exactly two lines, both the fork's
  `surface=` argument near line 1101; the flagged line 639 is upstream's media proxy untouched.

The fix for each belongs in a PR to `NousResearch/hermes-agent`. Patching them here would mean
re-resolving the same lines on every reconcile, which is the cost this file exists to avoid.

## Accepted risks: `actions/untrusted-checkout`

One instance of this rule is assessed and accepted. It is not dismissed and not marked
fixed: `.github/workflows/docker.yml:123` has no alert of its own - GitHub's analysis has never
reported it; a full local run of the actions pack does - and it is covered here as a risk that
has been assessed rather than a finding that was closed. The `install-e2e.yml` instance (#4322)
left this section when #289 fixed it. `.github/workflows/docker.yml:123`
(fork-side, from `f890999d4`) has no alert of its own - GitHub's analysis has never reported
it; a full local run of the actions pack does - and is covered here for the same reason.

What the rule detects: an `actions/checkout` step whose `ref` or `repository` comes from a
workflow input, in a workflow whose trigger it treats as non-privileged. It warns that the
caller chooses the code the job then runs.

| Instance | Job that runs it | Ref it takes |
|---|---|---|
| `.github/workflows/install-e2e.yml:469` (#4322) | `prepare-inputs` ("Prepare <os> leg inputs") | `inputs.tested-commit \|\| inputs.commit`, until #289 lands |
| `.github/workflows/docker.yml:123` | `mode` | `inputs.commit` |

Why neither is exploitable in this repository:

- `permissions:` is `contents: read` at workflow level in both files. Neither job receives a
  repository secret, a write scope, an environment, or the registry login (that belongs to
  `publish` and `release-publish`, which are not these steps), and both checkouts now pass
  `persist-credentials: false`, so the read-only workflow token is not written to `.git/config`
  while code from the checked-out tree runs. A step that asks for the token still gets it:
  `mode` passes `github.token` to `./.github/actions/detect-changes`, which is the same
  read-only token every lane in this repository runs with.
- The ref is gated before any job uses it, though not by one gate for every route.
  `install-e2e.yml`'s `pick-releases` job runs "Check the dispatched commit" and refuses a
  commit that is not on the default branch or named by a release or claim tag, plus "Check the
  test overlay", which refuses a `tested-commit` overlay that changes anything outside
  `tests/`; every job that checks the commit out needs `pick-releases`. That dispatched-commit
  check runs only for a manual dispatch (`inputs.commit != '' && inputs.release != true`): a
  stable-release or canary call passes `release: true` and rests on the caller's admission
  instead. `pick-releases` also checks the candidate out itself, sparse and unexecuted, before
  either check runs. `docker.yml`'s `commit` input is passed by `stable-release.yml` after its
  `admit` job resolves and verifies the release commit.
- Neither ref is a free-form branch name: `install-e2e.yml` takes a commit or a tests-only
  overlay of it, and `docker.yml` takes a release commit.
- On `pull_request` and `push`, `docker.yml` defines no inputs, so the `ref` at line 123 is
  empty and the step checks out the event's own ref: the PR merge commit or the pushed
  commit. Every `pull_request` lane in this repository does the same, with the same read-only
  token, and the local action it runs afterwards (`./.github/actions/detect-changes`) is
  repository code under review.

Why the finding is not patched instead:

- The inherited instance belongs upstream, per the table above (`008443b26a`).
- The fork-side `docker.yml` line follows the contract every lane here follows: every checkout
  is told which commit to test (`tests/ci/test_stable_release_commit_threading.py`). Dropping
  the input-named ref breaks that contract, and naming a checkout fork instead of
  `actions/checkout` would only hide the pattern from the rule while leaving the job exactly
  as privileged. Both were rejected. #4322 therefore stays open on purpose until upstream
  fixes the line introduced in `008443b26a`; this section is the record of the assessed risk,
  not a closure.

## SonarCloud (31 alerts: 18 high, 3 medium, 10 low)

| Where | Rule | Severity | Finding | Upstream commit that carries it |
|---|---|---|---|---|
| `apps/desktop/electron/desktop-plugins-root.ts:56` | `tssecurity:S2083` | high | I/O function calls should not be vulnerable to path injection attacks | `96fe4bc6ee fix(desktop-plugins): a plain-checked half with any link never holds, so its refusal is reported` |
| `apps/desktop/electron/desktop-plugins-root.ts:70` | `tssecurity:S2083` | high | I/O function calls should not be vulnerable to path injection attacks | `96fe4bc6ee fix(desktop-plugins): a plain-checked half with any link never holds, so its refusal is reported` |
| `apps/desktop/electron/desktop-plugins-root.ts:257` | `tssecurity:S2083` | high | I/O function calls should not be vulnerable to path injection attacks | `96fe4bc6ee fix(desktop-plugins): a plain-checked half with any link never holds, so its refusal is reported` |
| `apps/desktop/electron/desktop-plugins-root.ts:270` | `tssecurity:S2083` | high | I/O function calls should not be vulnerable to path injection attacks | `96fe4bc6ee fix(desktop-plugins): a plain-checked half with any link never holds, so its refusal is reported` |
| `apps/desktop/electron/desktop-plugins-root.ts:281` | `tssecurity:S2083` | high | I/O function calls should not be vulnerable to path injection attacks | `96fe4bc6ee fix(desktop-plugins): a plain-checked half with any link never holds, so its refusal is reported` |
| `apps/desktop/electron/desktop-plugins-root.ts:431` | `tssecurity:S2083` | high | I/O function calls should not be vulnerable to path injection attacks | `96fe4bc6ee fix(desktop-plugins): a plain-checked half with any link never holds, so its refusal is reported` |
| `apps/desktop/electron/desktop-plugins-root.ts:581` | `tssecurity:S2083` | high | I/O function calls should not be vulnerable to path injection attacks | `96fe4bc6ee fix(desktop-plugins): a plain-checked half with any link never holds, so its refusal is reported` |
| `apps/desktop/electron/desktop-plugins-root.ts:600` | `tssecurity:S2083` | high | I/O function calls should not be vulnerable to path injection attacks | `96fe4bc6ee fix(desktop-plugins): a plain-checked half with any link never holds, so its refusal is reported` |
| `cron/script_reader.py:78` | `pythonsecurity:S8707` | high | Agentic workflows should not be vulnerable to path injection attacks | `9d0852bd7f fix(cron): make the isolated script reader fail closed and bound its reads` |
| `hermes_cli/windows_package_update_gateways.py:94` | `pythonsecurity:S8707` | high | Agentic workflows should not be vulnerable to path injection attacks | `28e99c8cea fix(desktop): a failed update restarts a gateway in the mode it ran in, after every pause is cancelled` |
| `hermes_cli/windows_package_update_gateways.py:153` | `pythonsecurity:S8707` | high | Agentic workflows should not be vulnerable to path injection attacks | `28e99c8cea fix(desktop): a failed update restarts a gateway in the mode it ran in, after every pause is cancelled` |
| `hermes_cli/windows_package_update_gateways.py:170` | `pythonsecurity:S8707` | high | Agentic workflows should not be vulnerable to path injection attacks | `28e99c8cea fix(desktop): a failed update restarts a gateway in the mode it ran in, after every pause is cancelled` |
| `optional-skills/productivity/google-workspace/scripts/gws_bridge.py:113` | `pythonsecurity:S8705` | high | Agentic workflows should not be vulnerable to argument injection attacks | `5b749e6281 fix(skills): set stdin= on google-workspace subprocess calls` |
| `scripts/ci/playwright_shards.py:85` | `pythonsecurity:S8707` | high | Agentic workflows should not be vulnerable to path injection attacks | `8214de3727 perf(ci): ten wall-balanced Desktop core shards; re-run a failed spec alone` |
| `scripts/ci/refresh_slice_weights.py:43` | `pythonsecurity:S8705` | high | Agentic workflows should not be vulnerable to argument injection attacks | `41e631d01b fix(ci): keep Windows walls out of Linux slice weights; refresh script` |
| `scripts/ci/refresh_slice_weights.py:79` | `pythonsecurity:S8707` | high | Agentic workflows should not be vulnerable to path injection attacks | `41e631d01b fix(ci): keep Windows walls out of Linux slice weights; refresh script` |
| `scripts/ci/refresh_slice_weights.py:105` | `pythonsecurity:S8707` | high | Agentic workflows should not be vulnerable to path injection attacks | `41e631d01b fix(ci): keep Windows walls out of Linux slice weights; refresh script` |
| `scripts/run_tests_parallel.py:1066` | `pythonsecurity:S8707` | high | Agentic workflows should not be vulnerable to path injection attacks | `41e631d01b fix(ci): keep Windows walls out of Linux slice weights; refresh script` |
| `.github/workflows/install-e2e.yml:473` | `githubactions:S6506` | medium | HTTPS should be enforced on HTTP clients following redirects | `008443b26a fix(install-e2e): sample baselines with the workflow's own picker` |
| `apps/desktop/src/i18n/redesign/zh.ts:283` | `typescript:S2068` | medium | Credentials should not be hard-coded | `17ba62e070 feat(desktop): drive GPT-Live, Grok Voice and Gemini Live through one engine table` |
| `apps/desktop/src/i18n/redesign/zh.ts:285` | `typescript:S2068` | medium | Credentials should not be hard-coded | `17ba62e070 feat(desktop): drive GPT-Live, Grok Voice and Gemini Live through one engine table` |
| `.github/workflows/desktop-release-linux.yml:42` | `githubactions:S8233` | low | Write permissions should be defined at the job level | `3977bb4a5c perf(release): fail Linux bundle, pm-bundle and smoke hangs in minutes, not hours` |
| `.github/workflows/desktop-release-linux.yml:43` | `githubactions:S8264` | low | Read permissions should be defined at the job level | `3977bb4a5c perf(release): fail Linux bundle, pm-bundle and smoke hangs in minutes, not hours` |
| `.github/workflows/desktop-release-linux.yml:44` | `githubactions:S8233` | low | Write permissions should be defined at the job level | `3977bb4a5c perf(release): fail Linux bundle, pm-bundle and smoke hangs in minutes, not hours` |
| `.github/workflows/desktop-release-linux.yml:45` | `githubactions:S8233` | low | Write permissions should be defined at the job level | `3977bb4a5c perf(release): fail Linux bundle, pm-bundle and smoke hangs in minutes, not hours` |
| `.github/workflows/desktop-release-win32-bundle.yml:47` | `githubactions:S8233` | low | Write permissions should be defined at the job level | `5df1a8949a perf(release): start Windows acceptance from the published OLD at admit time` |
| `.github/workflows/desktop-release-win32-bundle.yml:48` | `githubactions:S8264` | low | Read permissions should be defined at the job level | `5df1a8949a perf(release): start Windows acceptance from the published OLD at admit time` |
| `.github/workflows/desktop-release-win32-bundle.yml:49` | `githubactions:S8233` | low | Write permissions should be defined at the job level | `5df1a8949a perf(release): start Windows acceptance from the published OLD at admit time` |
| `.github/workflows/desktop-release-win32-bundle.yml:50` | `githubactions:S8233` | low | Write permissions should be defined at the job level | `5df1a8949a perf(release): start Windows acceptance from the published OLD at admit time` |
| `ui-tui/src/lib/pendingInputs.ts:109` | `typescript:S4036` | low | OS commands should not rely on PATH resolution | `72a33d57fb fix(tui): keep the saved queue order when two /queue moves overlap` |
| `ui-tui/src/lib/pendingInputs.ts:121` | `typescript:S4036` | low | OS commands should not rely on PATH resolution | `72a33d57fb fix(tui): keep the saved queue order when two /queue moves overlap` |

## Files and where they came from

| File | Upstream commit |
|---|---|
| `.github/workflows/desktop-release-linux.yml` | `3977bb4a5c perf(release): fail Linux bundle, pm-bundle and smoke hangs in minutes, not hours` |
| `.github/workflows/desktop-release-win32-bundle.yml` | `5df1a8949a perf(release): start Windows acceptance from the published OLD at admit time` |
| `.github/workflows/install-e2e.yml` | `008443b26a fix(install-e2e): sample baselines with the workflow's own picker` |
| `agent/turn_api_error.py` | `631e3030d3 fix(recovery): a connect failure still rebuilds the primary when no fallback activates` |
| `apps/desktop/electron/desktop-plugins-root.ts` | `96fe4bc6ee fix(desktop-plugins): a plain-checked half with any link never holds, so its refusal is reported` |
| `apps/desktop/src/i18n/redesign/zh.ts` | `17ba62e070 feat(desktop): drive GPT-Live, Grok Voice and Gemini Live through one engine table` |
| `apps/desktop/src/lib/grok-live.ts` | `a5d924dee5 fix(voice): a dropped Grok forced message no longer stalls later replies` |
| `apps/desktop/src/store/connection-sockets.ts` | `5c0757f6cf fix(desktop): a roster that deferred a gateway does not clear its socket's word` |
| `apps/desktop/src/store/gateway.ts` | `195f6c43d4 fix(desktop): keep retrying a stall-parked machine slowly` |
| `cron/script_reader.py` | `9d0852bd7f fix(cron): make the isolated script reader fail closed and bound its reads` |
| `hermes_cli/windows_package_update_gateways.py` | `28e99c8cea fix(desktop): a failed update restarts a gateway in the mode it ran in, after every pause is cancelled` |
| `optional-skills/productivity/google-workspace/scripts/gws_bridge.py` | `5b749e6281 fix(skills): set stdin= on google-workspace subprocess calls` |
| `scripts/ci/playwright_shards.py` | `8214de3727 perf(ci): ten wall-balanced Desktop core shards; re-run a failed spec alone` |
| `scripts/ci/refresh_slice_weights.py` | `41e631d01b fix(ci): keep Windows walls out of Linux slice weights; refresh script` |
| `scripts/run_tests_parallel.py` | `41e631d01b fix(ci): keep Windows walls out of Linux slice weights; refresh script` |
| `tools/builtin/files/native.py` | `0a6a349847 refactor(files): move built-in file tools into tools/builtin/files/ (#167492)` |
| `ui-tui/src/lib/pendingInputs.ts` | `72a33d57fb fix(tui): keep the saved queue order when two /queue moves overlap` |


## Carried to the next reconcile

This list is a waiting list, not a permanent exemption. Every reconcile with upstream
starts by re-reading it:

1. For each alert below, check whether upstream has closed it (the alert no longer
   appears on the branch after the merge, or the upstream commit that fixes it is in
   the reconciled range).
2. Strike the closed ones from the tables above and note the upstream commit that
   closed it, so the diff shows the list shrinking.
3. Add any new inherited alert the reconcile brings in, with its upstream commit.

The list only shrinks by upstream fixing the code, and it only grows when a reconcile
brings new upstream code. An alert that is still open after two reconciles is worth
reporting upstream as a bug rather than carrying it again silently.
