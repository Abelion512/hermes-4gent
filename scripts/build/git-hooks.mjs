#!/usr/bin/env node
// Installs the lefthook git hooks for a local checkout. Runs from the root postinstall
// so `bun install` leaves a working checkout, and again from `prepare`.
//
// Skipped where hooks are noise: CI (the env vars below) and a checkout with no .git
// (a tarball, a packaged bundle). A failure warns and exits 0: hooks are local comfort,
// never a build requirement, and an install must not fail over them.
import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'

const ci = process.env.CI
if ((ci && ci !== '0' && ci !== 'false') || process.env.GITHUB_ACTIONS) process.exit(0)
if (!existsSync('.git')) process.exit(0)

const installed = spawnSync('lefthook', ['install'], { shell: true, stdio: 'ignore' })
if (installed.error || installed.status !== 0) {
  console.warn('git-hooks: could not install the lefthook hooks; run `bun run prepare` when lefthook is available')
}
