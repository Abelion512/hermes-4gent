// repository-remote.ts — which repository this install's update notes describe.
//
// The notes dialog and its "see all changes" link point at a GitHub repository.
// Upstream's answer is `NousResearch/hermes-agent`, but an install that runs a
// fork updates from that fork, so its notes and links belong to the fork.
//
// The checkout on disk is the only source that knows: the git remote it was
// installed from. This reads that remote directly — no git spawn, no network —
// because a packaged install carries no git binary and must keep answering
// upstream. Anything unreadable, non-GitHub, or malformed reports null, and the
// caller falls back to upstream rather than guessing.

import { readFileSync, statSync } from 'node:fs'
import * as path from 'node:path'

const GITHUB_HOSTS = new Set(['github.com', 'www.github.com'])
const SLUG_RE = /^[A-Za-z0-9][A-Za-z0-9._-]*\/[A-Za-z0-9._-]+$/

/** The host and path a remote URL names, for both URL and scp-like git syntax. */
function splitRemote(value: string): { host: string; path: string } | null {
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(value)) {
    try {
      const url = new URL(value)

      return { host: url.hostname.toLowerCase(), path: url.pathname }
    } catch {
      return null
    }
  }

  // scp-like: git@github.com:owner/repo.git — the colon is the path separator.
  const scp = /^(?:[^@/\s]+@)?([^:/\s]+):(?!\/)(.+)$/.exec(value)

  return scp ? { host: scp[1].toLowerCase(), path: scp[2] } : null
}

/** `owner/repo` from a git remote URL, when that remote is a GitHub repository. */
export function repositoryFromRemoteUrl(url: null | string | undefined): string | null {
  const value = url?.trim()

  if (!value) {
    return null
  }

  const remote = splitRemote(value)

  if (!remote || !GITHUB_HOSTS.has(remote.host)) {
    return null
  }

  const slug = remote.path
    .replace(/^\/+/, '')
    .replace(/\/+$/, '')
    .replace(/\.git$/i, '')

  return SLUG_RE.test(slug) && slug.split('/').length === 2 ? slug : null
}

/** The `url` of the `[remote "origin"]` section in a git config's text. */
export function originUrlFromConfig(config: string): string | null {
  let section: string | null = null

  for (const line of config.split(/\r?\n/)) {
    const trimmed = line.trim()

    if (!trimmed || trimmed.startsWith('#') || trimmed.startsWith(';')) {
      continue
    }

    const header = /^\[\s*([^\]\s]+)(?:\s+"([^"]*)")?\s*\]$/.exec(trimmed)

    if (header) {
      section = header[1].toLowerCase() === 'remote' ? (header[2] ?? '').toLowerCase() : null

      continue
    }

    if (trimmed.startsWith('[')) {
      section = null

      continue
    }

    const entry = /^url\s*=\s*(.+)$/i.exec(trimmed)

    if (section === 'origin' && entry) {
      return entry[1].trim()
    }
  }

  return null
}

/** The checkout's git directory: `.git` itself, or the pointer a worktree writes instead. */
function gitDir(root: string): string | null {
  const dot = path.join(root, '.git')

  try {
    if (statSync(dot).isDirectory()) {
      return dot
    }

    const pointer = /^gitdir:\s*(.+)$/i.exec(readFileSync(dot, 'utf8').trim())

    return pointer ? path.resolve(root, pointer[1].trim()) : null
  } catch {
    return null
  }
}

/**
 * The git directory that keeps `config`. A worktree's own git directory holds
 * only `HEAD`, `index`, `commondir` and `logs`; the config lives in the common
 * directory that `commondir` names, so reading it beside the pointer finds
 * nothing and the install would keep pointing at upstream.
 */
function configDir(dir: string): string {
  try {
    const pointer = readFileSync(path.join(dir, 'commondir'), 'utf8').trim()

    return pointer ? path.resolve(dir, pointer) : dir
  } catch {
    return dir
  }
}

/**
 * The repository this checkout's update notes belong to. Null for a packaged
 * install (no checkout), a non-GitHub origin, or an unreadable config — every
 * one of which keeps the notes on upstream.
 */
export function resolveCheckoutRepository(root: string): string | null {
  const dir = gitDir(root)

  if (!dir) {
    return null
  }

  try {
    return repositoryFromRemoteUrl(originUrlFromConfig(readFileSync(path.join(configDir(dir), 'config'), 'utf8')))
  } catch {
    return null
  }
}
