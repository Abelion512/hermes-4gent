import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const { validRange } = createRequire(import.meta.url)('semver')
const root = JSON.parse(readFileSync(resolve(repo, 'package.json'), 'utf8'))

// bun installs the workspaces and applies the overrides from package.json alone; there is
// no second file for them to live in.
test('workspaces and overrides live in package.json', () => {
  expect(Array.isArray(root.workspaces)).toBe(true)
  expect(root.workspaces).toContain('!apps/docs')
  expect(Object.keys(root.overrides ?? {}).length).toBeGreaterThan(20)
})

// Dependency lifecycle scripts run only for the names trusted here. The two the repo has
// always denied must stay out: get-windows fetches a win32 binding, unicode-animations is
// unused at runtime.
test('trustedDependencies names the allowed scripts and none of the denied ones', () => {
  const trusted = root.trustedDependencies ?? []
  expect(trusted).toEqual(expect.arrayContaining(['node-pty', 'lefthook']))
  for (const denied of ['get-windows', 'unicode-animations']) expect(trusted).not.toContain(denied)
})

// The npm refusal relies on engines.npm being no valid range under engine-strict (.npmrc),
// so keep both halves: a valid range here would let npm resolve the folder from the registry.
test('engines.npm stays unparseable so npm refuses a workspace folder', () => {
  expect(validRange(root.engines?.npm ?? '*')).toBeNull()
})
