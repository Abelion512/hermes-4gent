import { execFileSync } from 'node:child_process'
import { existsSync, globSync, readFileSync } from 'node:fs'
import { lockWorkspaces, parseBunLock } from '../scripts/build/bun-lock.mjs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { expect, test } from 'vitest'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const bun = process.env.BUN || 'bun'
const read = name => readFileSync(join(repo, name), 'utf8')

// A frozen install reads the lock and must not need to write it: a lock that drifted
// from package.json fails here instead of in the middle of a user's build.
test('bun.lock matches package.json: a frozen install rewrites nothing', () => {
  const before = read('bun.lock')
  execFileSync(bun, ['install', '--frozen-lockfile', '--lockfile-only', '--ignore-scripts'], { cwd: repo, stdio: 'pipe' })
  expect(read('bun.lock')).toBe(before)
}, 120_000)

// One lock, one package manager: the pnpm files this repo used to carry are gone.
test('no pnpm lock or workspace file is tracked', () => {
  for (const name of ['pnpm-lock.yaml', 'pnpm-workspace.yaml']) expect(existsSync(join(repo, name))).toBe(false)
})

// Every workspace the root declares is a workspace the lock records, so `bun install`
// at the root installs all of them.
test('the lock records every declared workspace', () => {
  const { workspaces } = JSON.parse(read('package.json'))
  const excluded = workspaces.filter(entry => entry.startsWith('!')).map(entry => entry.slice(1))
  const dirs = workspaces.filter(entry => !entry.startsWith('!'))
    .flatMap(pattern => globSync(pattern, { cwd: repo, exclude: excluded }))
    .filter(dir => existsSync(join(repo, dir, 'package.json')))
  expect(dirs.length).toBeGreaterThan(3)
  const lock = read('bun.lock')
  for (const dir of dirs) expect(lock).toContain(`"${dir}"`)
})

// bun resolves the overrides from package.json; a lock that skipped one would install a
// version the override exists to forbid.
test('every override is the version the lock holds', () => {
  const { overrides } = JSON.parse(read('package.json'))
  const lock = read('bun.lock')
  const missing = Object.entries(overrides)
    .filter(([, version]) => !lock.includes(`"${version}"`))
    .map(([key]) => key)
  expect(missing).toEqual([])
})

// bun.lock is one JSONC document: a lock that cannot be parsed is a lock no scanner can read either.
test('bun.lock parses as a single JSON document', () => {
  const text = read('bun.lock').replace(/,(\s*[}\]])/g, '$1')
  const parsed = JSON.parse(text)
  expect(parsed.lockfileVersion).toBeGreaterThanOrEqual(1)
  expect(Object.keys(parsed.packages ?? {}).length).toBeGreaterThan(100)
})

// node-deps.mjs reads the lock before any dependency exists, so the reader has to stand on
// its own and refuse a lock it cannot parse instead of guessing.
test('the standalone lock reader sees every workspace and refuses a broken lock', () => {
  const text = read('bun.lock')
  const dirs = lockWorkspaces(text)
  expect(Object.keys(dirs)[0]).toBe('.')
  expect(Object.keys(dirs)).not.toContain('')
  for (const dir of ['web', 'tests-js', 'ui-tui']) expect(dirs[dir]).toBe(true)
  expect(parseBunLock(text).lockfileVersion).toBeGreaterThanOrEqual(1)
  expect(() => parseBunLock('{"lockfileVersion": 1,')).toThrow(/not a JSON document/)
  expect(() => lockWorkspaces('{"lockfileVersion": 1}')).toThrow(/no workspaces/)
})
