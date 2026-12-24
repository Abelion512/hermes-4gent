import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { afterEach, expect, test } from 'vitest'
import { bunCommand, prepareNodeDependencies } from '../scripts/build/node-deps.mjs'

const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const roots = []
afterEach(() => { for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true }) })

// How the repository declares get-windows: the apps/desktop manifest field and whether the
// root trusts its build script. bun runs a dependency's lifecycle scripts only for a name in
// trustedDependencies, so an untrusted get-windows can never fail an install.
function repoDeclaration() {
  const manifest = JSON.parse(readFileSync(join(repo, 'apps/desktop/package.json'), 'utf8'))
  const field = ['dependencies', 'optionalDependencies', 'devDependencies'].find(name => manifest[name]?.['get-windows'])
  const root = JSON.parse(readFileSync(join(repo, 'package.json'), 'utf8'))
  return { field, trusted: (root.trustedDependencies ?? []).includes('get-windows'), version: manifest[field]['get-windows'] }
}

// A workspace whose desktop declares a local get-windows whose install script fails, as
// node-pre-gyp's fallback build does where no prebuilt exists (win32-arm64).
function fixture() {
  const base = mkdtempSync(join(tmpdir(), 'desktop get-windows-'))
  roots.push(base)
  const source = join(base, 'source')
  const env = { ...process.env, BUN_INSTALL_CACHE_DIR: join(base, 'cache') }
  const { field, version } = repoDeclaration()
  const vendor = join(source, 'vendor/get-windows')
  const write = (path, data) => { require('node:fs').mkdirSync(dirname(path), { recursive: true }); writeFileSync(path, data) }
  write(join(vendor, 'package.json'), JSON.stringify({ name: 'get-windows', version, main: 'index.js',
    scripts: { install: 'node -e "process.exit(1)"' } }))
  write(join(vendor, 'index.js'), '')
  write(join(vendor, 'main'), '')
  execFileSync(bunCommand(), ['pm', 'pack', '--destination', join(source, 'vendor')], { cwd: vendor, env, stdio: 'pipe' })
  const pinned = execFileSync(bunCommand(), ['--version'], { cwd: source, env, encoding: 'utf8' }).trim()
  write(join(source, 'package.json'), JSON.stringify({ name: 'fixture', packageManager: `bun@${pinned}`, private: true, workspaces: ['apps/desktop'] }))
  write(join(source, 'apps/desktop/package.json'), JSON.stringify({ name: 'desktop', version: '1.0.0',
    [field]: { 'get-windows': `file:../../vendor/get-windows-${version}.tgz` } }))
  execFileSync(bunCommand(), ['install', '--lockfile-only'], { cwd: source, env, stdio: 'pipe' })
  return { source, env }
}

test('get-windows stays a desktop dependency and its build script stays untrusted', () => {
  const { field, trusted } = repoDeclaration()
  expect(field).toBeTruthy()
  expect(trusted).toBe(false)
})

// The failing install script stands in for win32-arm64, which has no prebuilt. bun skips an
// untrusted dependency's scripts entirely, so the helper still installs and nothing fails.
test('the desktop install keeps get-windows even though its build script fails', () => {
  const { source, env } = fixture()
  prepareNodeDependencies({ source, workspaces: ['apps/desktop'], env })
  expect(existsSync(join(source, 'apps/desktop/node_modules/get-windows/main'))).toBe(true)
}, 60000)

// A get-windows that keeps its manifest but lost its helper passes the reuse receipt (it checks
// manifests), so the repair the staging error names, `hermes desktop --force-build`, passes
// --reinstall to install over it.
test('a reinstall restores a get-windows helper that the reuse receipt cannot see', () => {
  const { source, env } = fixture()
  const helper = join(source, 'apps/desktop/node_modules/get-windows/main')
  const prepare = reinstall => prepareNodeDependencies({ source, workspaces: ['apps/desktop'], env, reuse: true, reinstall })
  prepare(false)
  rmSync(helper)
  prepare(false)
  expect(existsSync(helper)).toBe(false)
  prepare(true)
  expect(existsSync(helper)).toBe(true)
}, 60000)
