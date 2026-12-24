import { execFileSync, spawn } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { lockTiming } from '../scripts/build/node-deps-lock.mjs'
import { bunCommand } from '../scripts/build/node-deps.mjs'

export const repo = resolve(dirname(fileURLToPath(import.meta.url)), '..')

// Fast lock recovery timings for tests where the previous owner is already dead (SIGKILL/SIGTERM).
export const FAST_DEAD_LOCK = { grace: 150, poll: 40, stale: 300 }

export function json(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(path, JSON.stringify(value))
}

export function vendor(source, name, scripts) {
  json(join(source, 'vendor', name, 'package.json'), { main: 'index.cjs', name, scripts, version: '1.0.0' })
  writeFileSync(join(source, 'vendor', name, 'index.cjs'), `module.exports = '${name}'`)
}

export function pinBun(source, version) {
  const path = join(source, 'package.json')
  const manifest = JSON.parse(readFileSync(path, 'utf8'))
  manifest.packageManager = `bun@${version}`
  json(path, manifest)
}

export function installs(source) {
  return existsSync(join(source, 'installs')) ? readFileSync(join(source, 'installs'), 'utf8').length : 0
}

export function webOnly(source) {
  return dirname(createRequire(join(source, 'web/package.json')).resolve('web-only/package.json'))
}

export function cli(source, ...args) {
  return [join(repo, 'scripts/build/node-deps.mjs'), '--source', source, ...args]
}

export function withLockTiming(overrides, fn) {
  const saved = { ...lockTiming }
  Object.assign(lockTiming, overrides)

  try {
    return fn()
  } finally {
    Object.assign(lockTiming, saved)
  }
}

export async function until(check) {
  for (let tries = 0; !check(); tries++) {
    if (tries > 300) {
      throw new Error('timed out')
    }

    await new Promise(done => setTimeout(done, 40))
  }
}

// Build the base bun workspace template once per worker (tarballs + lockfile + bun version pin)
// and copy it into each test's isolated temp directory to avoid repeating bun pack/lockfile spawns.
let cachedTemplate = null
let cachedBunVersion = null

export function bunVersion() {
  cachedBunVersion ??= execFileSync(bunCommand(), ['--version'], { encoding: 'utf8' }).trim()

  return cachedBunVersion
}

export function slowBun(roots, delay) {
  const dir = mkdtempSync(join(tmpdir(), 'slow bun-'))
  roots.push(dir)
  const started = join(dir, 'started')
  writeFileSync(
    join(dir, 'bun'),
    [
      '#!/bin/sh',
      `if [ "$1" = install ]; then trap 'kill $! 2>/dev/null; exit 130' INT; sleep ${delay} & echo "$$" >> '${started}'; wait $!; trap - INT; fi`,
      `exec '${bunCommand()}' "$@"`,
      ''
    ].join('\n')
  )
  chmodSync(join(dir, 'bun'), 0o755)

  return { env: env => ({ ...env, PATH: `${dir}${delimiter}${env.PATH}` }), started }
}

export function background(source, env, ...args) {
  // Production runs this script with node (hermes_cli/source_build.py); spawn the same
  // runtime the product uses instead of whatever runtime is running the tests.
  const child = spawn('node', cli(source, ...args), { detached: true, env, stdio: 'pipe' })
  let output = ''
  child.stdout.on('data', data => { output += data })
  child.stderr.on('data', data => { output += data })
  // Wait for 'close' rather than 'exit' so stdout/stderr pipes finish draining before output is read.
  const exit = new Promise(done => child.on('close', (code, signal) => done({ code, output, signal })))

  return {
    alive: () => {
      try {
        process.kill(-child.pid, 0)

        return true
      } catch {
        return false
      }
    },
    exit,
    kill: () => process.kill(-child.pid, 'SIGKILL'),
    resume: () => process.kill(-child.pid, 'SIGCONT'),
    signal: (name, group) => process.kill(group ? -child.pid : child.pid, name),
    stop: () => process.kill(-child.pid, 'SIGSTOP')
  }
}

function getTemplate() {
  if (cachedTemplate && existsSync(cachedTemplate.source)) {
    return cachedTemplate
  }

  const base = mkdtempSync(join(tmpdir(), 'node union template-'))
  const source = join(base, 'source')
  const env = { ...process.env, BUN_INSTALL_CACHE_DIR: join(base, 'cache') }

  vendor(source, 'root-only')
  vendor(source, 'tui-only')
  vendor(source, 'web-only', {
    install: `node -e "require('node:fs').writeFileSync('built', require('node:crypto').randomUUID())"`
  })

  for (const name of ['tui-only', 'web-only']) {
    execFileSync(bunCommand(), ['pm', 'pack', '--destination', join(source, 'vendor')], {
      cwd: join(source, 'vendor', name),
      env,
      stdio: 'pipe'
    })
  }

  json(join(source, 'package.json'), {
    dependencies: { 'root-only': 'file:vendor/root-only' },
    name: 'fixture',
    private: true,
    scripts: { postinstall: `node -e "require('node:fs').appendFileSync('installs', 'x')"` },
    // bun installs these workspaces from the root lock and runs the vendor build only
    // for a name it trusts.
    trustedDependencies: ['web-only'],
    workspaces: ['ui-tui', 'web', 'apps/desktop']
  })
  json(join(source, 'ui-tui/package.json'), {
    dependencies: { 'tui-only': 'file:../vendor/tui-only-1.0.0.tgz' },
    name: 'tui',
    version: '1.0.0'
  })
  json(join(source, 'web/package.json'), {
    dependencies: { 'web-only': 'file:../vendor/web-only-1.0.0.tgz' },
    name: 'web',
    version: '1.0.0'
  })
  json(join(source, 'apps/desktop/package.json'), {
    name: 'desktop',
    scripts: { postinstall: 'node -e "require(\'fs\').writeFileSync(\'electron-provisioned\',\'yes\')"' },
    version: '1.0.0'
  })
  execFileSync(bunCommand(), ['install', '--lockfile-only'], { cwd: source, env, stdio: 'pipe' })
  pinBun(source, bunVersion())
  cachedTemplate = { base, source }

  return cachedTemplate
}

export function disposeTemplate() {
  if (!cachedTemplate) {
    return
  }

  rmSync(cachedTemplate.base, { force: true, recursive: true })
  cachedTemplate = null
}

export function createFixture(roots) {
  const template = getTemplate()
  const base = mkdtempSync(join(tmpdir(), 'node union with spaces-'))
  roots.push(base)
  const source = join(base, 'source')
  cpSync(template.source, source, { recursive: true })

  const env = { ...process.env, BUN_INSTALL_CACHE_DIR: join(base, 'cache') }

  return { env, source }
}

export function addExtraOnly(source, env) {
  vendor(source, 'extra-only')
  json(join(source, 'web/package.json'), {
    dependencies: { 'extra-only': 'file:../vendor/extra-only', 'web-only': 'file:../vendor/web-only-1.0.0.tgz' },
    name: 'web',
    version: '1.0.0'
  })
  execFileSync(bunCommand(), ['install', '--lockfile-only'], { cwd: source, env, stdio: 'pipe' })
}
