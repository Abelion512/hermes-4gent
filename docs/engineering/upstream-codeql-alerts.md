# CodeQL alerts inherited from upstream

Three CodeQL alerts on the reconcile PR (#144) come from upstream code that the merge brought in, not from fork-side changes. They are recorded here because GitHub Issues is disabled in this repository, so resolving the PR threads would otherwise lose them.

| Where | Alert | Alert link | Upstream commit that carries it | In the fork before this merge |
|---|---|---|---|---|
| `.github/workflows/install-e2e.yml:435` | Checkout of untrusted code in a non-privileged context | [4322](https://github.com/Abelion512/hermes-4gent/security/code-scanning/4322) | `008443b26a` fix(install-e2e): sample baselines with the workflow's own picker | file existed, this line changed with the merge |
| `apps/desktop/src/lib/grok-live.ts:283` | Unvalidated dynamic method call | [4389](https://github.com/Abelion512/hermes-4gent/security/code-scanning/4389) | `a5d924dee5` fix(voice): a dropped Grok forced message no longer stalls later replies | no, the file is new here |
| `apps/desktop/src/store/connection-sockets.ts:49` | Remote property injection | [4326](https://github.com/Abelion512/hermes-4gent/security/code-scanning/4326) | `5c0757f6cf` fix(desktop): a roster that deferred a gateway does not clear its socket's word | no, the file is new here |

Provenance: PR #144 merges `NousResearch/hermes-agent` main at `002cf073f7` (merge commit `da5549f60b`) into this fork. All three files above come from that merge unchanged; none of them was edited while resolving conflicts.

Plan: the fix belongs upstream in `NousResearch/hermes-agent`, not as a fork-side patch. This fork keeps upstream's code verbatim during reconciliation so the next reconcile does not re-litigate the same lines. Once the alerts are fixed upstream, the next reconcile clears them here.

## SonarCloud findings from the same merge

The same reconcile brought twelve SonarCloud findings on upstream code. None of them is a false positive; each is a real pattern upstream shipped, recorded here for the same reason: the fix belongs upstream, not in a fork-side patch.

| Where | Finding | Upstream commit that carries it |
|---|---|---|
| `cron/script_reader.py:78` | Agentic workflows should not be vulnerable to path injection attacks | `9d0852bd7f` fix(cron): make the isolated script reader fail closed and bound its reads |
| `hermes_cli/windows_package_update_gateways.py:94`, `:153`, `:170` | Agentic workflows should not be vulnerable to path injection attacks | `28e99c8cea` fix(desktop): a failed update restarts a gateway in the mode it ran in, after every pause is cancelled |
| `optional-skills/productivity/google-workspace/scripts/gws_bridge.py:113` | Agentic workflows should not be vulnerable to argument injection attacks | `5b749e6281` fix(skills): set stdin= on google-workspace subprocess calls |
| `scripts/ci/playwright_shards.py:85` | Agentic workflows should not be vulnerable to path injection attacks | `8214de3727` perf(ci): ten wall-balanced Desktop core shards; re-run a failed spec alone |
| `scripts/ci/refresh_slice_weights.py:44`, `:79`, `:105` | Agentic workflows should not be vulnerable to argument and path injection attacks | `41e631d01b` fix(ci): keep Windows walls out of Linux slice weights; refresh script |
| `.github/workflows/install-e2e.yml:474` | HTTPS should be enforced on HTTP clients following redirects | `008443b26a` fix(install-e2e): sample baselines with the workflow's own picker |
| `apps/desktop/src/i18n/redesign/zh.ts:283`, `:285` | Credentials should not be hard-coded | `17ba62e070` feat(desktop): drive GPT-Live, Grok Voice and Gemini Live through one engine table |

Two of these are worth a second look before they go upstream: the `zh.ts` hits are locale copy that SonarCloud reads as a hard-coded credential, and the `install-e2e.yml` hit is an HTTP client that follows a redirect. Both are upstream's call to make.
