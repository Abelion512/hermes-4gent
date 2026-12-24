import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, test } from 'vitest'

const script = join(dirname(fileURLToPath(import.meta.url)), '../scripts/build/git-hooks.mjs')
const roots = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

// A checkout whose PATH carries a lefthook that records that it ran.
function checkout({ git = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'git hooks-'))
  roots.push(root)
  if (git) mkdirSync(join(root, '.git'))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  const calls = join(root, 'calls')
  writeFileSync(join(bin, 'lefthook'), ['#!/bin/sh', `echo "$@" >> '${calls}'`, ''].join('\n'))
  chmodSync(join(bin, 'lefthook'), 0o755)
  const run = env => spawnSync(process.execPath, [script], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, CI: '', GITHUB_ACTIONS: '', PATH: `${bin}${delimiter}${process.env.PATH}`, ...env },
  })
  const called = () => (existsSync(calls) ? readFileSync(calls, 'utf8').trim() : '')
  return { called, run }
}

test('CI installs no hooks', () => {
  for (const env of [{ CI: '1' }, { CI: 'true' }, { GITHUB_ACTIONS: 'true' }]) {
    const { called, run } = checkout()
    const result = run(env)
    expect(result.status).toBe(0)
    expect(called()).toBe('')
  }
})

test('a checkout with .git installs the hooks', () => {
  const { called, run } = checkout()
  expect(run({}).status).toBe(0)
  expect(called()).toBe('install')
})

test('a tree with no .git installs nothing', () => {
  const { called, run } = checkout({ git: false })
  expect(run({}).status).toBe(0)
  expect(called()).toBe('')
})

test('a failing lefthook warns instead of failing the install', () => {
  const root = mkdtempSync(join(tmpdir(), 'git hooks fail-'))
  roots.push(root)
  mkdirSync(join(root, '.git'))
  const bin = join(root, 'bin')
  mkdirSync(bin)
  writeFileSync(join(bin, 'lefthook'), '#!/bin/sh\nexit 1\n')
  chmodSync(join(bin, 'lefthook'), 0o755)
  const result = spawnSync(process.execPath, [script], {
    cwd: root, encoding: 'utf8',
    env: { ...process.env, CI: '', GITHUB_ACTIONS: '', PATH: `${bin}${delimiter}${process.env.PATH}` },
  })
  expect(result.status).toBe(0)
  expect(result.stderr).toContain('could not install the lefthook hooks')
})
