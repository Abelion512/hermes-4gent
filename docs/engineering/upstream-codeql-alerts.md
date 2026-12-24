# Static-analysis alerts inherited from upstream

Every alert below is on code that came from `NousResearch/hermes-agent` main - at one of the
upstream commits recorded for it (for example `e74fcb0b`, merged here in `938038c0a`, or
`fb241c64aa`, merged here in `2a71c9d89e`) - not from a fork-side change. The merge resolved
conflicts without editing any of these lines.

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

## Accepted risk: `actions/untrusted-checkout` on `docker.yml`

`.github/workflows/docker.yml:123` has no alert of its own - GitHub's analysis has never
reported it; a full local run of the actions pack does - and it is recorded here as a risk that
has been assessed rather than a finding that was closed. The other instance of this rule in the
repository, `.github/workflows/install-e2e.yml:469` (#4322), is gone: #289 stopped handing the
`prepare-inputs` checkout a caller-supplied ref.

What the rule detects: an `actions/checkout` step whose `ref` or `repository` comes from a
workflow input, in a workflow whose trigger it treats as non-privileged. It warns that the
caller chooses the code the job then runs.

| Instance | Job that runs it | Ref it takes |
|---|---|---|
| `.github/workflows/docker.yml:123` | `mode` | `inputs.commit` |

Why it is not exploitable in this repository:

- `permissions:` is `contents: read` at workflow level, the `mode` job receives no repository
  secret, write scope, environment or registry login (those belong to `publish` and
  `release-publish`), and the checkout passes `persist-credentials: false`, so the read-only
  workflow token is not written to `.git/config` while code from the checked-out tree runs. A
  step that asks for the token still gets it: `mode` passes `github.token` to
  `./.github/actions/detect-changes`, the same read-only token every lane in this repository
  runs with.
- The ref is a release commit: `docker.yml`'s `commit` input is passed by `stable-release.yml`
  after its `admit` job resolves and verifies the release commit, and it is never a free-form
  branch name.
- On `pull_request` and `push`, `docker.yml` defines no inputs, so the `ref` at line 123 is
  empty and the step checks out the event's own ref: the PR merge commit or the pushed commit.
  Every `pull_request` lane in this repository does the same, with the same read-only token, and
  the local action it runs afterwards (`./.github/actions/detect-changes`) is repository code
  under review.

Why it is not patched instead:

- The line follows the contract every lane here follows: every checkout is told which commit to
  test (`tests/ci/test_stable_release_commit_threading.py`). Dropping the input-named ref breaks
  that contract, and naming a checkout fork instead of `actions/checkout` would only hide the
  pattern from the rule while leaving the job exactly as privileged. Both were rejected. This
  section is the record of the assessed risk, not a closure.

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


## Reconcile 2026-12-23 (`fb241c64aa`, merged here in `2a71c9d89e`)

The next upstream import brought sixteen CodeQL alerts on code this fork does not own. Every file
below is byte-identical to upstream `fb241c64aa` (blob comparison, not a diff of a hunk), and the
two dependency alerts sit on packages pinned to upstream's exact versions at the time of the
alert (`pillow 13.0.0`; `pypdf 6.21.4`, later bumped to 7.4.2 by #555).

Each row carries its owner and the reading of the flow, so a later reconcile can re-check it
instead of re-deriving it. `REAL` means the flow is genuinely reachable; `TERBATAS` means the
flow is reachable but a guard or a bound already narrows it; `FALSE POSITIVE` means the data is
not what the rule says it is.

| Alert | Where | Rule | Severity | Reading | Owner | Why |
|---|---|---|---|---|---|---|
| #4440 | `gateway/run_loop_acceptance.py:67` | `hermes/py/credential-in-output` | error | FALSE POSITIVE | upstream | Nilai yang dicetak adalah id klaim loop-tick (`loop_tick_id`, turn_id/admission identity), bukan kredensial; rule cocok karena namanya `token`. |
| #4327 | `tools/builtin/files/native.py:71` | `hermes/py/overly-permissive-file` | warning | TERBATAS | upstream | 0o666 hanya saat target belum ada; umask tetap berlaku dan itu file temp acak `O_EXCL` yang langsung di-replace. Dipatch di fork; wait-list di bawah. |
| #4441 | `agent/transports/video_read.py:79` | `hermes/py/weak-sensitive-data-hashing` | warning | FALSE POSITIVE | upstream | sha1 atas path berkas dengan `usedforsecurity=False` untuk membuat id pendek; tidak ada data sensitif yang di-hash. |
| #4521 | `apps/desktop/electron/api-transport.ts:463` | `js/insufficient-password-hash` | warning | FALSE POSITIVE | upstream | sha256 atas bagian scope auth untuk kunci cache, supaya token mentah tidak masuk kunci; bukan hash password, bukan verifikasi. |
| #4519 | `apps/desktop/public/notification-worker.js:287` | `js/missing-origin-check` | warning | TERBATAS | upstream | Pesan service worker hanya datang dari origin sendiri; handler menjawab id klien ke port pengirim. |
| #3958 | `optional-skills/research/gitnexus-explorer/scripts/proxy.mjs:83` | `js/path-injection` | error | TERBATAS | upstream | Path di-resolve lalu diperiksa harus di dalam base (cek separator) sebelum dibaca. |
| #3782 | `optional-skills/web-development/scrollcraft/scripts/serve.mjs:40` | `js/path-injection` | error | TERBATAS | upstream | Sama: penjaga di baris 37 sebelum `statSync`/`readFileSync`. |
| #3783 | `optional-skills/web-development/scrollcraft/scripts/serve.mjs:40` | `js/path-injection` | error | TERBATAS | upstream | Instance kedua dari berkas dan penjaga yang sama. |
| #3478 | `apps/desktop/src/store/session-gone-latch.ts:105` | `js/polynomial-redos` | warning | TERBATAS | upstream | Regex atas pesan galat gateway; panjangnya terbatas, worst case polinomial bukan eksponensial. |
| #4326 | `apps/desktop/src/store/connection-sockets.ts:57` | `js/remote-property-injection` | warning | FALSE POSITIVE | upstream | Objeknya `Object.create(null)` (`socketRecord()`), jadi tidak ada prototype yang bisa diracuni. |
| #4495 | `apps/desktop/src/store/session-dot-state.ts:131` | `js/remote-property-injection` | warning | FALSE POSITIVE | upstream | `next` dibuat dengan `Object.create(null)`, tidak ada prototype untuk diracuni. |
| #4520 | `apps/desktop/src/store/session-dot-state.ts:148` | `js/remote-property-injection` | warning | FALSE POSITIVE | upstream | Sama: `next` adalah `Object.create(null)`. |
| #4200 | `hermes_cli/cli_modern_layout.py:54` | `py/redos` | error | REAL | upstream | Eksponensial dan terukur: baris `>` + `\t>` 33 karakter 14,6 ms, 41 karakter 228 ms. Dampaknya CLI macet saat merender satu baris jawaban model. Dipatch di fork; wait-list di bawah. |
| #4201 | `hermes_cli/cli_modern_layout.py:137` | `py/redos` | error | REAL | upstream | Regex penutup fenced block, pola `(?:\s*>\s?)*` yang sama: 41 karakter 133 ms. Dipatch di fork; wait-list di bawah. |
| #4506 | `uv.lock:1` | `CVE-2026-137940` | warning | REAL | upstream | Pillow 13.0.0, advisory GHSA-rr9w-vmjp-9cg9: rentan `<= 13.0.0`, `first_patched_version` null. Tidak ada versi patch; pin sama dengan upstream. |
| #4516 | `uv.lock:1` | `CVE-2026-150312` | warning | REAL | upstream | pypdf 6.21.4, GHSA-vxwm-8m4v-3m2w: rentan `< 7.2.0`, patched 7.2.0. Ditutup oleh #555 (6.21.4 -> 7.4.2), bukan carry. |

Three rows are open decisions rather than closures:

- **#4200 and #4201 (`py/redos`)** are real and measurable: the `(?:\s*>\s?)*` prefix in
  `hermes_cli/cli_modern_layout.py` backtracks exponentially on a row of `>` and tab, 41
  characters taking 228 ms and 133 ms. The damage is a stalled CLI while rendering one line of a
  model's answer. Upstream is the owner and this fork does not send upstream pull requests, so the
  owner chose a fork-side patch; it is carried in the wait-list below, which is what keeps it from
  being re-resolved silently on the next reconcile.
- **#4506 (`CVE-2026-137940`, Pillow)** has no patched release: the advisory lists `<= 13.0.0`
  as vulnerable and names no fixed version. There is nothing to bump until upstream publishes one.

**#4516 (`CVE-2026-150312`, pypdf)** is closed by #555 (6.21.4 -> 7.4.2), not carried here.

The sixteen `hermes/py/path-injection` alerts from the same reconcile are tracked separately, with
their own triage; they are deliberately absent from this table rather than left half-read.


## Patched in the fork (wait-list, 2026-12-23)

Three of the alerts above are real and reachable, and the owner chose a fork-side patch instead of
waiting for upstream (this repository does not open pull requests against upstream). Each row is a
waiting-list entry: **delete the row once upstream's own fix is inside the reconciled range**, and
delete the fork's line with it, because at that point the line is upstream's again and re-applying
the patch on top of a fixed upstream is the conflict this file exists to prevent.

| Alert | Where | Rule | Fork fix | Delete this row when |
|---|---|---|---|---|
| #4200 | `hermes_cli/cli_modern_layout.py:54` | `py/redos` | `(?:\s*>\s?)*\s*` -> `(?:\s*+>\s?+)*+\s*+` (possessive quantifiers) | upstream's `_FENCE_ROW_RE` no longer backtracks on a row of `>` |
| #4201 | `hermes_cli/cli_modern_layout.py:137` | `py/redos` | the same idiom in `_FENCE_CLOSE_RE` | upstream's `_FENCE_CLOSE_RE` is fixed |
| #4327 | `tools/builtin/files/native.py:71` | `hermes/py/overly-permissive-file` | the temp file is always `0o600`; no `0o666` for a target that does not exist yet | upstream creates the temp at `0o600` (or uses `mkstemp`) |

Two things a later reconcile needs to know about these three:

- The possessive quantifiers change no match: 3,721 candidate rows (quote prefixes, list markers,
  fence rows, plus 4,000 random strings over ` >`~-*\t1.)ax`) give identical matches, groups and
  spans on both patterns, and the new one runs in 1-2 microseconds at 201 characters where the old
  one took 12 ms at 33 characters and did not finish at 40. `requires-python` is `>=3.11`, so the
  syntax is available.
- The `native.py` patch is a deliberate behaviour change: a file the agent creates at a path that
  does not exist yet now lands at `0o600` instead of `umask & 0o666`. That is the point of the
  alert, and it is why the row is a patch and not a dismissal.


## Carried to the next reconcile

This list is a waiting list, not a permanent exemption. Every reconcile with upstream
starts by re-reading it:

1. For each alert above, check whether upstream has closed it (the alert no longer
   appears on the branch after the merge, or the upstream commit that fixes it is in
   the reconciled range).
2. Strike the closed ones from the tables above and note the upstream commit that
   closed it, so the diff shows the list shrinking.
3. Add any new inherited alert the reconcile brings in, with its upstream commit.

The list only shrinks by upstream fixing the code, and it only grows when a reconcile
brings new upstream code. An alert that is still open after two reconciles is worth
reporting upstream as a bug rather than carrying it again silently.
