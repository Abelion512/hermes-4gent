# CodeQL alerts inherited from upstream

Three CodeQL alerts on the reconcile PR (#144) come from upstream code that the merge brought in, not from fork-side changes. They are recorded here because GitHub Issues is disabled in this repository, so resolving the PR threads would otherwise lose them.

| Where | Alert | Alert link | Upstream commit that carries it | In the fork before this merge |
|---|---|---|---|---|
| `.github/workflows/install-e2e.yml:435` | Checkout of untrusted code in a non-privileged context | [4322](https://github.com/Abelion512/hermes-4gent/security/code-scanning/4322) | `008443b26a` fix(install-e2e): sample baselines with the workflow's own picker | file existed, this line changed with the merge |
| `apps/desktop/src/lib/grok-live.ts:283` | Unvalidated dynamic method call | [4389](https://github.com/Abelion512/hermes-4gent/security/code-scanning/4389) | `a5d924dee5` fix(voice): a dropped Grok forced message no longer stalls later replies | no, the file is new here |
| `apps/desktop/src/store/connection-sockets.ts:49` | Remote property injection | [4326](https://github.com/Abelion512/hermes-4gent/security/code-scanning/4326) | `5c0757f6cf` fix(desktop): a roster that deferred a gateway does not clear its socket's word | no, the file is new here |

Provenance: PR #144 merges `NousResearch/hermes-agent` main at `002cf073f7` (merge commit `da5549f60b`) into this fork. All three files above come from that merge unchanged; none of them was edited while resolving conflicts.

Plan: the fix belongs upstream in `NousResearch/hermes-agent`, not as a fork-side patch. This fork keeps upstream's code verbatim during reconciliation so the next reconcile does not re-litigate the same lines. Once the alerts are fixed upstream, the next reconcile clears them here.
