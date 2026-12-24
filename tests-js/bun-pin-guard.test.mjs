import { spawnSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const semver = createRequire(import.meta.url)('semver')
const root = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))
const pinned = String(root.packageManager ?? '').replace(/^bun@/, '')

function preinstall(userAgent) {
  return spawnSync(root.scripts.preinstall, {
    cwd: repo, shell: true, encoding: 'utf8',
    env: { ...process.env, npm_config_user_agent: userAgent },
  })
}

test('packageManager pins a bun that engines.bun admits', () => {
  expect(pinned).toMatch(/^\d+\.\d+\.\d+/)
  expect(semver.satisfies(pinned, root.engines?.bun)).toBe(true)
  for (const version of ['0.8.9', '1.0.0']) expect(semver.satisfies(version, root.engines?.bun)).toBe(false)
})

test.each([
  'npm/11.19.0 node/v26.12.1 linux x64 workspaces/false',
  'yarn/1.22.22 npm/? node/v26.12.1 linux x64',
  'pnpm/12.15.0 npm/? node/? linux x64',
  'corp-agent/1',
  '',
])('the root preinstall refuses %j and names bun', userAgent => {
  const run = preinstall(userAgent)
  expect(run.stderr).toContain('installs with bun')
  expect(run.status).toBe(1)
})

// The only installer the guard lets through is bun itself, whatever version it reports.
test.each(['bun/1.5.0 npm/? node/v26.12.1 linux x64', 'bun/1.6.3'])('the root preinstall accepts %j', userAgent => {
  const run = preinstall(userAgent)
  expect(run.stderr).toBe('')
  expect(run.status).toBe(0)
})
