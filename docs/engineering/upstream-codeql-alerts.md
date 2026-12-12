# Static-analysis alerts inherited from upstream

Every alert below is on code that came from `NousResearch/hermes-agent` main at
`002cf073f7` (merged here in `da5549f60b`), not from a fork-side change. The merge
resolved conflicts without editing any of these lines.

This file exists because GitHub Issues is disabled in this repository: the PR threads
for each alert are answered with a pointer here and resolved, so the merge is not
blocked on inherited findings, and the record survives the merge.

The fix belongs upstream, not in a fork-side patch. This fork keeps upstream's code
verbatim during reconciliation so the next reconcile does not re-litigate the same
lines; once upstream fixes an alert, the next reconcile clears it here.

Two gates stay red on this PR because of these alerts: the CodeQL check and the
SonarCloud quality gate (Reliability and Security rating on new code). They are red
on inherited code, not on the reconciliation itself.

## CodeQL (6 alerts: 5 high, 1 medium, 0 low)

| Where | Rule | Severity | Finding | Upstream commit that carries it |
|---|---|---|---|---|
| `agent/turn_api_error.py:137` | `hermes/py/credential-in-output` | high | Credential written to output | `631e3030d3 fix(recovery): a connect failure still rebuilds the primary when no fallback activates` |
| `apps/desktop/src/lib/grok-live.ts:283` | `js/unvalidated-dynamic-method-call` | high | Unvalidated dynamic method call | `a5d924dee5 fix(voice): a dropped Grok forced message no longer stalls later replies` |
| `apps/desktop/src/store/connection-sockets.ts:49` | `js/remote-property-injection` | high | Remote property injection | `5c0757f6cf fix(desktop): a roster that deferred a gateway does not clear its socket's word` |
| `apps/desktop/src/store/gateway.ts:796` | `js/tainted-format-string` | high | Use of externally-controlled format string | `195f6c43d4 fix(desktop): keep retrying a stall-parked machine slowly` |
| `tools/builtin/files/native.py:71` | `hermes/py/overly-permissive-file` | high | Overly permissive file permissions | `0a6a349847 refactor(files): move built-in file tools into tools/builtin/files/ (#167492)` |
| `.github/workflows/install-e2e.yml:428` | `actions/untrusted-checkout/medium` | medium | Checkout of untrusted code in a non-privileged context | `008443b26a fix(install-e2e): sample baselines with the workflow's own picker` |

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
