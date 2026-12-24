import { execFileSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join } from 'node:path'

import { afterAll, afterEach, expect, test } from 'vitest'

import { bunCommand, prepareNodeDependencies } from '../scripts/build/node-deps.mjs'
import { bunVersion, cli, createFixture, disposeTemplate, installs, json, pinBun, webOnly } from './node-deps-fixture.mjs'

const roots = []
const fixture = () => createFixture(roots)

afterEach(() => {
  for (const root of roots.splice(0)) {
    rmSync(root, { force: true, recursive: true })
  }
})

afterAll(() => {
  disposeTemplate()
})

test('bun is resolved from PATH, then from $BUN_INSTALL, and named when missing', () => {
  const base = mkdtempSync(join(tmpdir(), 'bun resolution-'))
  roots.push(base)
  const name = process.platform === 'win32' ? 'bun.exe' : 'bun'
  const onPath = join(base, name)
  writeFileSync(onPath, '')
  expect(bunCommand({ env: { PATH: base } })).toBe(onPath)
  const install = join(base, 'install')
  mkdirSync(join(install, 'bin'), { recursive: true })
  const installed = join(install, 'bin', name)
  writeFileSync(installed, '')
  expect(bunCommand({ env: { PATH: '', BUN_INSTALL: install } })).toBe(installed)
  expect(() => bunCommand({ env: { PATH: '', BUN_INSTALL: join(base, 'absent') } })).toThrow(/bun is required on PATH/)
})

test('selection fails closed on implicit, unknown or missing workspaces', () => {
  const { env, source } = fixture()
  expect(() => prepareNodeDependencies({ env, source, workspaces: [] })).toThrow(/workspace/)
  expect(() => prepareNodeDependencies({ env, source, workspaces: ['missing'] })).toThrow(/workspace/)
  expect(() => prepareNodeDependencies({ env, source, workspaces: ['.'] })).toThrow(/workspace/)
  rmSync(join(source, 'apps/desktop'), { recursive: true })
  expect(() => prepareNodeDependencies({ env, source, workspaces: ['apps/desktop'] })).toThrow(/workspace/)
  expect(existsSync(join(source, 'node_modules'))).toBe(false)
}, 30000)

test('read-only dependency preparation reuses complete receipts but refuses missing inputs', () => {
  const { env, source } = fixture()
  const options = { env, reuse: true, source, workspaces: ['web'] }
  expect(() => prepareNodeDependencies({ ...options, install: false })).toThrow(/disabled/)
  expect(existsSync(join(source, 'node_modules'))).toBe(false)
  prepareNodeDependencies(options)
  const receipt = readFileSync(join(source, 'node_modules/.hermes-node-deps'))
  prepareNodeDependencies({ ...options, install: false })
  prepareNodeDependencies(options)
  expect(installs(source)).toBe(1)
  rmSync(webOnly(source), { recursive: true })
  expect(() => prepareNodeDependencies({ ...options, install: false })).toThrow(/disabled/)
  expect(readFileSync(join(source, 'node_modules/.hermes-node-deps'))).toEqual(receipt)
  prepareNodeDependencies(options)
  rmSync(join(source, 'web/node_modules/web-only'))
  expect(() => prepareNodeDependencies({ ...options, install: false })).toThrow(/disabled/)
}, 30000)

test('reuse refuses a gutted package directory and repairs it', () => {
  const { env, source } = fixture()
  const options = { env, reuse: true, source, workspaces: ['web'] }
  prepareNodeDependencies(options)
  // #128935: an external cleanup or snapshot restore can leave the directory while stripping its contents.
  const gutted = webOnly(source)
  rmSync(gutted, { recursive: true })
  mkdirSync(gutted)
  expect(() => prepareNodeDependencies({ ...options, install: false })).toThrow(/disabled/)
  prepareNodeDependencies(options)
  expect(createRequire(join(source, 'web/package.json'))('web-only')).toBe('web-only')
}, 30000)

test('native toolchain admission rejects a changed compiler without breaking ordinary builders', () => {
  const { env, source } = fixture()
  const options = { env, reuse: true, source, workspaces: ['web'] }
  prepareNodeDependencies({ ...options, nativeToolchain: 'native-first' })
  const built = readFileSync(join(webOnly(source), 'built'), 'utf8')
  prepareNodeDependencies({ ...options, install: false })
  prepareNodeDependencies({ ...options, install: false, nativeToolchain: 'native-first' })
  expect(() => prepareNodeDependencies({ ...options, install: false, nativeToolchain: 'native-second' })).toThrow(/disabled/)
  expect(readFileSync(join(webOnly(source), 'built'), 'utf8')).toBe(built)
  execFileSync(process.execPath, cli(source, '--workspace', 'web', '--reuse', '--native-toolchain', 'native-second'), { env, stdio: 'pipe' })
  expect(readFileSync(join(webOnly(source), 'built'), 'utf8')).not.toBe(built)
  prepareNodeDependencies({ ...options, install: false, nativeToolchain: 'native-second' })
  prepareNodeDependencies({ ...options, install: false })
}, 30000)

test('one locked preparation retains the requested union without provisioning desktop', () => {
  const { env, source } = fixture()
  const lock = readFileSync(join(source, 'bun.lock'))
  prepareNodeDependencies({ env, source, workspaces: ['ui-tui', 'web', 'ui-tui'] })

  for (const [workspace, name] of [['ui-tui', 'tui-only'], ['web', 'web-only']]) {
    expect(createRequire(join(source, workspace, 'package.json'))(name)).toBe(name)
  }

  expect(createRequire(join(source, 'package.json'))('root-only')).toBe('root-only')
  // bun installs the whole workspace set and runs each workspace's own lifecycle scripts,
  // so desktop's postinstall runs even though the selection never named it.
  expect(existsSync(join(source, 'apps/desktop/electron-provisioned'))).toBe(true)
  expect(readFileSync(join(source, 'bun.lock'))).toEqual(lock)
  execFileSync(process.execPath, cli(source, '--workspace', 'ui-tui', '--workspace', 'web'), { cwd: tmpdir(), env, stdio: 'pipe' })
  expect(createRequire(join(source, 'web/package.json'))('web-only')).toBe('web-only')
}, 30000)

test('electron: false installs Desktop without preparing its Electron binary', () => {
  const { env, source } = fixture()
  json(join(source, 'vendor/electron/package.json'), { name: 'electron', version: '1.0.0' })
  json(join(source, 'apps/desktop/package.json'), {
    devDependencies: { electron: 'file:../../vendor/electron' },
    name: 'desktop',
    version: '1.0.0'
  })
  execFileSync(bunCommand(), ['install', '--lockfile-only'], { cwd: source, env, stdio: 'pipe' })
  prepareNodeDependencies({ electron: false, env, source, workspaces: ['apps/desktop'] })
  expect(existsSync(join(source, 'apps/desktop/node_modules/electron/package.json'))).toBe(true)
  // Provisioning reads the installed package: the fixture's has no binary, so it refuses
  // instead of reporting a ready Electron.
  expect(() => prepareNodeDependencies({ env, source, workspaces: ['apps/desktop'] })).toThrow(/Electron/)
}, 30000)

test('web-only selection provisions no sibling and rejects stale locks without rewriting them', () => {
  const { env, source } = fixture()
  rmSync(join(source, 'apps/desktop'), { recursive: true })
  prepareNodeDependencies({ env, source, workspaces: ['web'] })
  // The whole set is installed; what the selection decides is what this run provisions.
  expect(existsSync(join(source, 'ui-tui/node_modules'))).toBe(true)
  expect(existsSync(join(source, 'apps/desktop/electron-provisioned'))).toBe(false)
  const lock = readFileSync(join(source, 'bun.lock'))
  json(join(source, 'web/package.json'), { dependencies: { 'web-only': '9.0.0' }, name: 'web', version: '1.0.0' })
  expect(() => prepareNodeDependencies({ env, source, workspaces: ['web'] })).toThrow()
  expect(readFileSync(join(source, 'bun.lock'))).toEqual(lock)
}, 30000)

test('a restored completed install retains postinstall outputs only for matching inputs', () => {
  const { env, source } = fixture()
  prepareNodeDependencies({ env, reuse: true, source, workspaces: ['ui-tui', 'web'] })
  const artifact = 'node_modules/postinstall-output'
  writeFileSync(join(source, artifact), 'built')
  const restored = join(mkdtempSync(join(tmpdir(), 'restored node union-')), 'source')
  roots.push(dirname(restored))
  cpSync(source, restored, { recursive: true, verbatimSymlinks: true })
  prepareNodeDependencies({ env, reuse: true, source: restored, workspaces: ['web', 'ui-tui'] })
  expect(readFileSync(join(restored, artifact), 'utf8')).toBe('built')
  execFileSync(process.execPath, cli(restored, '--workspace', 'web', '--workspace', 'ui-tui', '--reuse'), { cwd: tmpdir(), env, stdio: 'pipe' })
  expect(readFileSync(join(restored, artifact), 'utf8')).toBe('built')
  expect(createRequire(join(restored, 'web/package.json'))('web-only')).toBe('web-only')

  prepareNodeDependencies({ env, reuse: true, source: restored, workspaces: ['web'] })
  expect(existsSync(join(restored, artifact))).toBe(false)
  // bun installs every workspace, so the sibling tree comes back too; the receipt for
  // the narrower selection is what must not be reused.
  expect(existsSync(join(restored, 'ui-tui/node_modules'))).toBe(true)
  writeFileSync(join(restored, artifact), 'built again')
  json(join(restored, 'web/package.json'), { dependencies: { 'web-only': '9.0.0' }, name: 'web', version: '1.0.0' })
  expect(() => prepareNodeDependencies({ env, reuse: true, source: restored, workspaces: ['web'] })).toThrow()
  cpSync(join(source, 'web/package.json'), join(restored, 'web/package.json'))
  prepareNodeDependencies({ env, reuse: true, source: restored, workspaces: ['web'] })
  expect(readFileSync(join(restored, artifact), 'utf8')).toBe('built again')
}, 30000)

test('reuse repairs a missing installed package and reruns a forced install', () => {
  const { env, source } = fixture()
  const options = { env, reuse: true, source, workspaces: ['web'] }
  const marker = () => readFileSync(join(webOnly(source), 'built'), 'utf8')
  prepareNodeDependencies(options)
  const first = marker()
  prepareNodeDependencies(options)
  expect(marker()).toBe(first)
  rmSync(webOnly(source), { recursive: true })
  prepareNodeDependencies(options)
  const repaired = marker()
  expect(repaired).not.toBe(first)
  expect(createRequire(join(source, 'web/package.json'))('web-only')).toBe('web-only')
  prepareNodeDependencies({ ...options, reuse: false })
  expect(marker()).not.toBe(repaired)
}, 30000)

test('configuration name casing does not invalidate a completed install', () => {
  const fixtureEnv = fixture()
  const { source } = fixtureEnv
  const env = Object.fromEntries(Object.entries(fixtureEnv.env).filter(([key]) => key.toLowerCase() !== 'pnpm_config_child_concurrency'))
  const options = { reuse: true, source, workspaces: ['web'] }
  prepareNodeDependencies({ ...options, env: { ...env, pnpm_config_child_concurrency: '2' } })
  prepareNodeDependencies({ ...options, env: { ...env, PNPM_CONFIG_CHILD_CONCURRENCY: '2' } })
  expect(installs(source)).toBe(1)
  prepareNodeDependencies({ ...options, env: { ...env, PNPM_CONFIG_CHILD_CONCURRENCY: '3' } })
  expect(installs(source)).toBe(2)
}, 30000)

test('the download retry policy does not invalidate a completed install', () => {
  const { env, source } = fixture()
  const options = { reuse: true, source, workspaces: ['web'] }
  prepareNodeDependencies({ ...options, env })
  prepareNodeDependencies({ ...options, env: { ...env, pnpm_config_fetch_retries: '1' }, install: false })
  expect(installs(source)).toBe(1)
}, 30000)

test('the receipt is keyed on the lockfile and the workspace settings', () => {
  const { env, source } = fixture()
  const options = { env, reuse: true, source, workspaces: ['web'] }
  prepareNodeDependencies(options)
  json(join(source, 'package.json'), { ...JSON.parse(readFileSync(join(source, 'package.json'), 'utf8')), trustedDependencies: ['web-only', 'root-only'] })
  expect(() => prepareNodeDependencies({ ...options, install: false })).toThrow(/disabled/)
  prepareNodeDependencies(options)
  prepareNodeDependencies({ ...options, install: false })
  writeFileSync(join(source, 'bun.lock'), `${readFileSync(join(source, 'bun.lock'), 'utf8')}\n`)
  expect(() => prepareNodeDependencies({ ...options, install: false })).toThrow(/disabled/)
  prepareNodeDependencies(options)
  expect(installs(source)).toBe(3)
}, 30000)

test('an npm-installed tree is removed before the first bun install', () => {
  const { env, source } = fixture()
  json(join(source, 'node_modules/.package-lock.json'), { packages: {} })
  json(join(source, 'node_modules/web-only/package.json'), { name: 'web-only', version: '0.9.0' })
  json(join(source, 'web/node_modules/npm-only/package.json'), { name: 'npm-only', version: '1.0.0' })
  prepareNodeDependencies({ env, source, workspaces: ['web'] })
  expect(readdirSync(join(source, 'node_modules')).filter(name => name.startsWith('.ignored'))).toEqual([])
  expect(readdirSync(join(source, 'web/node_modules')).filter(name => name.startsWith('.ignored'))).toEqual([])
  expect(existsSync(join(source, 'node_modules/.package-lock.json'))).toBe(false)
  expect(existsSync(join(source, 'web/node_modules/npm-only'))).toBe(false)
  expect(createRequire(join(source, 'web/package.json'))('web-only')).toBe('web-only')
}, 30000)

// #150031: a failed install must keep the previous install.
test('a failed install restores the previously installed trees', () => {
  const { env, source } = fixture()
  const options = { env, reuse: true, source, workspaces: ['ui-tui', 'web'] }
  prepareNodeDependencies(options)
  const receipt = readFileSync(join(source, 'node_modules/.hermes-node-deps'))
  const lock = readFileSync(join(source, 'bun.lock'), 'utf8')
  // A dependency the frozen lock does not carry: bun refuses before it writes a tree.
  json(join(source, 'web/package.json'), {
    dependencies: { picocolors: '1.1.1', 'web-only': 'file:../vendor/web-only-1.0.0.tgz' },
    name: 'web',
    version: '1.0.0'
  })
  expect(() => execFileSync(process.execPath, cli(source, '--workspace', 'ui-tui', '--workspace', 'web', '--reuse'), { env, stdio: 'pipe' })).toThrow(/frozen/)

  for (const [workspace, name] of [['ui-tui', 'tui-only'], ['web', 'web-only']]) {
    expect(createRequire(join(source, workspace, 'package.json'))(name)).toBe(name)
  }

  expect(createRequire(join(source, 'package.json'))('root-only')).toBe('root-only')
  expect(readFileSync(join(source, 'node_modules/.hermes-node-deps'))).toEqual(receipt)
  expect(readFileSync(join(source, 'bun.lock'), 'utf8')).toBe(lock)
}, 30000)

// A wrapper that answers --version with a fixed string and runs the real bun for everything else.
function fakeBun(version) {
  const fake = mkdtempSync(join(tmpdir(), 'bun version-'))
  roots.push(fake)
  const spawned = join(fake, 'spawned')
  const file = join(fake, 'version')
  writeFileSync(file, version)
  mkdirSync(join(fake, 'bin'))
  const executable = join(fake, 'bin/bun')
  writeFileSync(
    executable,
    ['#!/bin/sh', `printf '%s\\n' "$1" >> '${spawned}'`, `if [ "$1" = --version ]; then cat '${file}'; exit 0; fi`, `exec '${bunCommand()}' "$@"`, ''].join('\n')
  )
  chmodSync(executable, 0o755)
  return { path: join(fake, 'bin'), setVersion: value => writeFileSync(file, value), spawned }
}

test.skipIf(process.platform === 'win32')('a bun other than the packageManager pin is refused before anything is installed', () => {
  const { env, source } = fixture()
  pinBun(source, bunVersion())
  const fake = fakeBun('0.0.1')
  const options = { env: { ...env, PATH: `${fake.path}${delimiter}${env.PATH}` }, reuse: true, source, workspaces: ['web'] }
  expect(() => prepareNodeDependencies(options)).toThrow(new RegExp(`bun ${bunVersion().replaceAll('.', '\\.')} is required \\(package\\.json packageManager\\), found 0\\.0\\.1`))
  expect(readFileSync(fake.spawned, 'utf8')).toBe('--version\n')
  expect(existsSync(join(source, 'node_modules'))).toBe(false)
  fake.setVersion(bunVersion())
  prepareNodeDependencies(options)
}, 30000)

test.skipIf(process.platform === 'win32')('a source without a packageManager bun pin is refused with the reason', () => {
  const { env, source } = fixture()
  const manifest = JSON.parse(readFileSync(join(source, 'package.json'), 'utf8'))
  delete manifest.packageManager
  json(join(source, 'package.json'), manifest)
  expect(() => prepareNodeDependencies({ env, source, workspaces: ['web'] })).toThrow(/pins no bun \(packageManager: bun@<version>\)/)
  expect(existsSync(join(source, 'node_modules'))).toBe(false)
}, 30000)
