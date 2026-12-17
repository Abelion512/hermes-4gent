# BUN.md — why bun, with numbers

**Why:** the repo owner's choice. Not a performance claim; the numbers below are the cost, not the pitch.

## Six criteria, measured on hermes-4gent @ 6175b2131 (bun 1.4.5, node 26.12.1, pnpm 12.15.0).
The branch is based on main @ 196e7f447; the numbers were measured before the rebase.

| # | Criterion | Result |
| --- | --- | --- |
| 1 | Versions identical to `pnpm-lock.yaml` (1.202 entries) | **1.083 of 1.086 names exact.** Three known differences, accepted (see below). |
| 2 | Zero phantom dependencies | **Pass.** apps/desktop 120/120, web 44/44, bootstrap-installer 26/26, ui-tui 16/16, shared 11/11, tests-js 15/15 — 0 extra, 0 missing. |
| 3 | Typecheck error set identical | **Pass.** 32 errors, identical set (diffed after sorting). |
| 4 | Fast JS suite | **Pass.** 2 failed / 21 passed / 1 skipped, same test names as pnpm. |
| 5 | Native binaries work | **Pass.** esbuild 0.28.2 runs; `node-pty` `pty.node` loads (4 exports). |
| 6 | Two clean installs identical | **Pass.** 1.056 packages, same `bun.lock` sha256, same size, both runs. |
| — | 15 security pins active in `bun.lock` | **Pass.** lodash 4.18.1, dompurify 3.5.0, katex 0.19.0, minimatch 11.0.10, glob 14.0.6, tar 8.0.2, cross-spawn 7.1.2, brace-expansion 5.0.12, nanoid 6.0.2, undici 7.30.1, postcss 8.5.29, ip-address 10.7.4, yaml 2.9.1, vitest 4.1.12, js-yaml 4.3.2. |

## Known version differences (accepted, no overrides added)

| Package | pnpm | bun | Why |
| --- | --- | --- | --- |
| `ci-info` | 4.3.1 + 4.4.0 | 4.3.1 | two minors in one major, one per dependent; a range override can only keep one |
| `fs-extra` | 11.3.1 + 11.4.1 | 11.3.1 | same: two minors in one major for different dependents |
| `semver` | 7.7.4 + 7.8.6 | 7.8.6 | same: two minors in one major for different dependents |

## Two accepted costs

- **+51 MB** `node_modules` (1.020 MB vs 969 MB): bun isolated keeps a copy per package under `node_modules/.bun/`, pnpm hardlinks to a global store.
- **Two postinstalls must be trusted** (`esbuild`, `node-pty`, plus `lefthook`, `get-windows`, `unicode-animations`) via `trustedDependencies`. Bun does not run lifecycle scripts by default.

## Still open

- `nix.yml`'s `pnpm-deps-hash` job is still keyed on `pnpm-lock.yaml`; there is no bun equivalent yet.
- `tests-js` still asserts the pnpm workspace files: `pnpm-workspace-policy.test.mjs` and
  `desktop-get-windows-install.test.mjs` read `pnpm-workspace.yaml` and `pnpm-lock.yaml` at import
  time, so they cannot pass until they are ported to `bunfig.toml` and `bun.lock`.
- `osv-scanner.yml` no longer scans the JS workspace lockfile: OSV-Scanner cannot parse `bun.lock`.
- `tests-os.yml` still installs pnpm for the tests that drive PM's own Node.
- `apps/docs` and the other standalone npm projects keep npm; `docs-site-checks.yml` still calls npm.
- The three version differences above need parent-scoped overrides to reproduce exactly.
