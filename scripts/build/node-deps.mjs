#!/usr/bin/env node
import { execFileSync, spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, writeFileSync } from 'node:fs'
import { constants as osConstants } from 'node:os'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { parseArgs } from 'node:util'

import { prepareElectronRuntime } from './electron-runtime.mjs'
import { JOB_SIGNALS, lockCheckout } from './node-deps-lock.mjs'
import { lockWorkspaces } from './bun-lock.mjs'

// bun ships one native executable (bun.exe on Windows, never a .cmd shim), so it
// runs without a shell and paths stay argv.
export function bunCommand({ env = process.env } = {}) {
  const name = process.platform === 'win32' ? 'bun.exe' : 'bun'
  for (const dir of (env.PATH || env.Path || '').split(delimiter)) {
    const bin = dir && join(dir, name)
    if (bin && existsSync(bin)) return bin
  }
  // A checkout installed through the PM toolchain keeps bun outside PATH for a
  // process started without `source ./activate`.
  const installed = env.BUN_INSTALL && join(env.BUN_INSTALL, 'bin', name)
  if (installed && existsSync(installed)) return installed
  // Under `bun run`, this process is bun: it was started by path, not from PATH.
  if (basename(process.execPath) === name && existsSync(process.execPath)) return process.execPath
  throw new Error('bun is required on PATH')
}

function bunVersion(bun, { source, env }) {
  return execFileSync(bun, ['--version'], { cwd: source, env, encoding: 'utf8' }).trim()
}

// The pin the lockfile is written and installed with: packageManager in package.json.
function pinnedBun(source) {
  const path = join(source, 'package.json')
  let declared
  try {
    declared = JSON.parse(readFileSync(path, 'utf8')).packageManager
  } catch (error) {
    throw new Error(`cannot read the bun pin from ${path}: ${error.message}`)
  }
  const version = typeof declared === 'string' && declared.startsWith('bun@') ? declared.slice(4) : undefined
  if (!version) throw new Error(`${path} pins no bun (packageManager: bun@<version>)`)
  return version
}

// Every package directory an installed project links: each direct dependency of each
// selected project. bun keeps one hoisted store under node_modules/.bun and links each
// project's tree into it, so a removed slot shows up here as a directory with no
// manifest. Optional dependencies are skipped: the host may not support them.
function linkedPackageDirs(source, projects) {
  const dirs = []
  for (const project of projects) {
    const manifestPath = join(source, project, 'package.json')
    if (!existsSync(manifestPath)) continue
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'))
    for (const name of Object.keys({ ...manifest.dependencies, ...manifest.devDependencies })) {
      dirs.push(join(source, project, 'node_modules', name))
    }
  }
  return dirs
}

function completedInstallMatches({ source, receipt, projects, lockText, key, nativeKey }) {
  if (!existsSync(receipt)) return false
  const expected = `${key}\n${createHash('sha256').update(lockText).digest('hex')}\n`
  if (nativeKey !== undefined) {
    const nativeReceipt = `${receipt}.native-toolchain`
    if (!existsSync(nativeReceipt) || readFileSync(nativeReceipt, 'utf8') !== `${expected}${nativeKey}\n`) return false
  }
  // Probe each installed package's manifest, not its directory: a partial cleanup
  // or snapshot restore can leave gutted directories behind, and product builders
  // resolve tools through these manifests (#128935).
  return readFileSync(receipt, 'utf8') === expected
    && linkedPackageDirs(source, projects).every(dir => existsSync(join(dir, 'package.json')))
}

// The reuse check reads the trees: an error from a run that lost its lock meanwhile (the new owner
// moved them aside) is the lost lock, not a missing file.
function reusable(lock, paths) {
  try {
    return completedInstallMatches(paths)
  } catch (error) {
    lock.check()
    throw error
  }
}

// A frozen bun install trusts the trees it finds, so it neither restores a gutted
// package nor reruns dependency builds for a changed toolchain or configuration.
// Every install starts from empty trees; bun's global cache keeps that local, and an
// npm-made tree goes with them instead of being left behind.
// The previous trees are moved aside, not deleted, until the install succeeds: an
// unreachable registry would otherwise leave no node_modules at all (#150031). Both
// generations are on disk while bun runs.
// .cache/node-deps-previous holds trees.json (written first: the projects whose trees
// move, and those with none, whose partial trees a restore removes), each
// <project>/node_modules, and `complete` once every tree has moved.
function previousTrees(source, check) {
  const cache = join(source, '.cache')
  const aside = join(cache, 'node-deps-previous')
  const record = join(aside, 'trees.json')
  const complete = join(aside, 'complete')
  // bun writes its hoisted store last, and only when an install succeeds.
  const finished = join(source, 'node_modules/.bun')
  // Renamed away first: a delete killed halfway must never leave a partial set
  // under the name restore reads.
  // Every step that changes the trees first checks that this run still holds the lock.
  const discard = () => {
    check()
    if (existsSync(aside)) renameSync(aside, join(cache, `node-deps-discard-${process.pid}-${Date.now()}`))
    for (const name of existsSync(cache) ? readdirSync(cache) : []) {
      if (!name.startsWith('node-deps-discard-')) continue
      check()
      rmSync(join(cache, name), { recursive: true, force: true, maxRetries: 3 })
    }
  }
  const tree = project => join(source, project, 'node_modules')
  // `complete` goes first, so a restore killed halfway is resumed, never mistaken
  // for a set a finished install replaced. Each step can run again.
  const restore = () => {
    check()
    rmSync(complete, { force: true })
    const { moved = [], absent = [] } = existsSync(record) ? JSON.parse(readFileSync(record, 'utf8')) : {}
    for (const project of absent) {
      check()
      rmSync(tree(project), { recursive: true, force: true, maxRetries: 3 })
    }
    for (const project of moved) {
      const kept = join(aside, project, 'node_modules')
      // Gone: already put back. A workspace the checkout no longer has (a pull
      // dropped it) is discarded with the set.
      if (!existsSync(kept) || !existsSync(join(source, project, 'package.json'))) continue
      check()
      rmSync(tree(project), { recursive: true, force: true, maxRetries: 3 })
      check()
      renameSync(kept, tree(project))
    }
    discard()
  }
  // A set left aside means a run was killed. Once every tree had moved, a bun
  // install that finished since (that run's, or a manual one) is newer than the set
  // and stays; otherwise the move or a restore was cut short and is completed.
  const recover = () => (existsSync(complete) && existsSync(finished) ? discard() : restore())
  const moveAside = projects => {
    const moved = projects.filter(project => existsSync(tree(project)))
    check()
    mkdirSync(aside, { recursive: true })
    // Renamed into place: a run killed (or out of space) mid-write must never leave a record
    // that every later run fails to parse.
    writeFileSync(`${record}.tmp`, JSON.stringify({ moved, absent: projects.filter(project => !moved.includes(project)) }))
    renameSync(`${record}.tmp`, record)
    try {
      for (const project of moved) {
        check()
        mkdirSync(join(aside, project), { recursive: true })
        moveTree(tree(project), join(aside, project, 'node_modules'))
      }
      check()
      writeFileSync(complete, '')
    } catch (error) {
      if (error.code !== 'ENODEPSLOCK') restore()
      throw error
    }
  }
  return { recover, restore, discard, moveAside }
}

// A node_modules that is a mount point (a container volume) cannot be renamed (EBUSY),
// nor one whose .cache is another filesystem (EXDEV): it is emptied in place, as before
// #150031, and only that tree cannot come back. On Windows EBUSY is an open file; deleting
// around it would gut the tree, so the move fails and the set is restored.
function moveTree(from, to) {
  try {
    renameSync(from, to)
  } catch (error) {
    if (error.code !== 'EXDEV' && !(error.code === 'EBUSY' && process.platform !== 'win32')) throw error
    console.warn(`node-deps: cannot move ${from} aside (${error.code}); deleting it, so a failed install cannot restore it`)
    for (const entry of readdirSync(from)) rmSync(join(from, entry), { recursive: true, force: true, maxRetries: 3 })
  }
}

// What this run installs and the key its receipt carries, read once the run holds the lock: an
// update that changed them while this run waited is installed, not judged against older files.
function dependencyInputs({ source, workspaces, env, nativeToolchain, electron, ignoreScripts }) {
  const lockText = readFileSync(join(source, 'bun.lock'), 'utf8')
  const projects = Object.keys(lockWorkspaces(lockText)).sort()
  const selected = [...new Set(workspaces.map(workspace => {
    // bun installs the whole workspace set from the root lock, so a path it does not
    // record can never be installed: fail here rather than report a tree it lacks.
    if (workspace === '.' || !projects.includes(workspace) || !existsSync(join(source, workspace, 'package.json'))) {
      throw new Error(`Unknown or missing locked workspace: ${workspace}`)
    }
    return workspace
  }))].sort()
  const prepareElectron = electron && selected.includes('apps/desktop')
    && Boolean(JSON.parse(readFileSync(join(source, 'apps/desktop/package.json'), 'utf8')).devDependencies?.electron)
  const bun = bunCommand({ env })
  const version = bunVersion(bun, { source, env })
  // packageManager is the pin this checkout's lockfile was written with.
  const pinned = pinnedBun(source)
  if (pinned !== version) {
    throw new Error(`bun ${pinned} is required (package.json packageManager), found ${version} at ${bun}`)
  }
  // bun installs every workspace from one lock; the selection names the trees this run
  // must prove installed, not a subset to fetch.
  // --ignore-scripts for a prepared copy that is never run from: bun runs every installed
  // workspace's lifecycle scripts, and a staged tree has neither the .git the root hook
  // installer looks for nor a reason to build Electron.
  const args = ignoreScripts ? ['install', '--frozen-lockfile', '--ignore-scripts'] : ['install', '--frozen-lockfile']
  const inputs = createHash('sha256').update(JSON.stringify({
    node: process.versions.node, bun: version, platform: process.platform, arch: process.arch, args,
    // bun installs the whole set for any selection, so the selection is part of what a
    // receipt certifies: a narrower run must not reuse a wider run's receipt.
    selected,
    // Windows Python uppercases inherited keys. Cache locations change where bun keeps
    // data, and the retry policy how it downloads, not what it installs.
    config: Object.entries(env).filter(([key]) => /^(p?npm_config_|bun_install_)/i.test(key)
      && !/^(p?npm_config_(cache|cache_dir|store_dir|state_dir|offline|prefer_offline|fetch_retries|fetch_retry_\w+)|bun_install_cache_dir)$/i.test(key))
      .map(([key, value]) => [key.toLowerCase(), value]).sort(),
  }))
  const files = ['bun.lock', 'package.json', '.npmrc', ...projects.filter(path => path !== '.').map(path => join(path, 'package.json'))].sort()
  for (const file of files) {
    inputs.update(file).update('\0').update(existsSync(join(source, file)) ? readFileSync(join(source, file)) : '<missing>').update('\0')
  }
  const nativeKey = nativeToolchain === undefined ? undefined : JSON.stringify(nativeToolchain)
  return { lockText, projects, selected, prepareElectron, bun, args, key: inputs.digest('hex'), nativeKey }
}

/** Install the full requested workspace union in one strict, locked operation.
 *  ``electron: false`` leaves Desktop's Electron binary unprepared, for builds that never run it. */
export function prepareNodeDependencies({ source, workspaces, env = process.env, reuse = false, reinstall = false, install = true, nativeToolchain, electron = true, ignoreScripts = false }) {
  source = resolve(source)
  if (!Array.isArray(workspaces) || workspaces.length === 0) {
    throw new Error('Select at least one workspace; implicit all-workspace installation is not allowed')
  }
  // This receipt certifies dependency preparation, never compiled product freshness.
  // Keep it inside the cached tree so removing node_modules also removes the receipt.
  const receipt = join(source, 'node_modules/.hermes-node-deps')
  // Ordinary product builders consume the baseline receipt; preparation also
  // binds lifecycle outputs to its compiler/SDK identity.
  const nativeReceipt = `${receipt}.native-toolchain`
  const lock = lockCheckout(source)
  let selected
  try {
    const inputs = dependencyInputs({ source, workspaces, env, nativeToolchain, electron, ignoreScripts })
    const { lockText, projects, prepareElectron, bun, args, key, nativeKey } = inputs
    selected = inputs.selected
    const previous = previousTrees(source, lock.check)
    previous.recover()
    // `reinstall` (`hermes desktop --force-build`) installs over a matching receipt, which proves
    // only each package's manifest: a package missing other files is repaired, and re-receipted.
    if (reuse && !reinstall && reusable(lock, { source, receipt, projects, lockText, key, nativeKey })) {
      lock.check()
      if (prepareElectron) prepareElectronRuntime({ source, install, env, run: lock.run })
      console.log(`node-deps: reusing completed install (${selected.join(', ')})`)
      lock.release()
      return { source, workspaces: selected }
    }
    if (!install) throw new Error('Workspace dependencies are stale or missing and lazy installs are disabled; run an explicit build/update')
    // The receipts live inside the trees, so they leave and return with them.
    previous.moveAside(projects)
    try {
      console.log(`node-deps: installing workspace dependencies with bun (${selected.join(', ')})...`)
      lock.check()
      lock.run(bun, args, { cwd: source, env })
      // bun records nothing about which trees it linked: the trees are the record.
      const missing = linkedPackageDirs(source, ['.', ...selected]).filter(dir => !existsSync(join(dir, 'package.json')))
      if (missing.length) {
        throw new Error(`bun did not link ${missing.length} installed package(s) of ${selected.join(', ')}, e.g. ${missing[0]}`)
      }
      lock.check()
      if (prepareElectron) prepareElectronRuntime({ source, install, env, run: lock.run })
    } catch (error) {
      // A run that lost the lock leaves the trees, and the set aside, to the run that holds it.
      if (error.code === 'ENODEPSLOCK') throw error
      previous.restore()
      console.error('node-deps: install failed; restored the previously installed dependencies')
      throw error
    }
    if (reuse) {
      const completed = `${key}\n${createHash('sha256').update(readFileSync(join(source, 'bun.lock'))).digest('hex')}\n`
      lock.check()
      writeFileSync(receipt, completed)
      if (nativeKey !== undefined) {
        lock.check()
        writeFileSync(nativeReceipt, `${completed}${nativeKey}\n`)
      }
    }
    // The install succeeded: a set that cannot be deleted now (an antivirus or indexer handle on
    // Windows) is discarded by the next run's recovery instead of failing this one.
    try {
      previous.discard()
    } catch (error) {
      if (error.code === 'ENODEPSLOCK') throw error
      console.warn(`node-deps: could not delete the previous dependencies yet (${error.code ?? error.message}); the next run removes them`)
    }
  } catch (error) {
    // A release that fails too (a leaked guard) must not hide why the run failed.
    try {
      lock.release()
    } catch (release) {
      console.warn(`node-deps: could not release the checkout lock (${release.message})`)
    }
    throw error
  }
  lock.release()
  return { source, workspaces: selected }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  // The Python bundle driver uses this same resolver, not a second layout probe.
  if (process.argv[2] === '--bun') {
    const child = spawnSync(bunCommand(), process.argv.slice(3), { stdio: 'inherit' })
    if (child.error) throw child.error
    process.exit(child.status ?? 1)
  }
  const { values } = parseArgs({ options: {
    source: { type: 'string' }, workspace: { type: 'string', multiple: true },
    reuse: { type: 'boolean', default: false },
    reinstall: { type: 'boolean', default: false },
    'no-install': { type: 'boolean', default: false },
    'native-toolchain': { type: 'string' },
  } })
  if (!values.source) throw new Error('--source is required')
  try {
    prepareNodeDependencies({ source: values.source, workspaces: values.workspace, reuse: values.reuse, reinstall: values.reinstall, install: !values['no-install'], nativeToolchain: values['native-toolchain'] })
  } catch (error) {
    // A child ended by a job signal this run outlived (the relay's 128 + n): exit as that signal
    // would have, 130 for Ctrl-C, now that the trees are back.
    const interrupted = JOB_SIGNALS.map(name => 128 + osConstants.signals[name]).includes(error.status)
    if (!interrupted) throw error
    console.error(`node-deps: ${error.message} (exit ${error.status})`)
    process.exit(error.status)
  }
}
