/**
 * Version and release-date comparison for the update check.
 *
 * The rule this module exists for: a value nobody can parse is "not known", and
 * "not known" is never "newer". A build tag such as `git.cb8693f.dirty`, the
 * word `unknown`, or an empty string all mean the same thing here - there is
 * nothing to compare, so nothing may be claimed from it.
 */

export type ParsedVersion = {
  /** Numeric segments, most significant first. Empty when the value did not parse. */
  core: number[]
  /** A pre-release tag (`beta.1`), which sorts before the release it belongs to. */
  prerelease: null | string
  valid: boolean
}

const NUMERIC = /^\d+$/

/** `v1.2.3-beta.1` and `1.2` both parse; `unknown`, `git.abc.dirty` and `` do not. */
export function parseVersion(raw: null | string | undefined): ParsedVersion {
  const value = (raw ?? '').trim().replace(/^v/i, '')

  if (!value) {
    return { core: [], prerelease: null, valid: false }
  }

  const [main, ...rest] = value.split('-')
  const segments = main.split('.')

  // A segment that is not a number (a git hash, a branch name, `dirty`) is not a
  // version: guessing at it would be worse than admitting it is unknown.
  if (segments.length === 0 || !segments.every(segment => NUMERIC.test(segment))) {
    return { core: [], prerelease: null, valid: false }
  }

  return {
    core: segments.map(segment => Number(segment)),
    prerelease: rest.length > 0 ? rest.join('-') : null,
    valid: true
  }
}

/**
 * Positive when `a` is newer than `b`, negative when older, 0 when equal, and
 * null when either side is unreadable - the caller must not read null as 0.
 */
export function compareVersions(a: null | string | undefined, b: null | string | undefined): null | number {
  const left = parseVersion(a)
  const right = parseVersion(b)

  if (!left.valid || !right.valid) {
    return null
  }

  const length = Math.max(left.core.length, right.core.length)

  for (let index = 0; index < length; index += 1) {
    const l = left.core[index] ?? 0
    const r = right.core[index] ?? 0

    if (l !== r) {
      return l > r ? 1 : -1
    }
  }

  // Same numbers: a pre-release is older than the release it leads up to.
  if (left.prerelease === right.prerelease) {
    return 0
  }
  if (left.prerelease === null) {
    return 1
  }
  if (right.prerelease === null) {
    return -1
  }

  return left.prerelease > right.prerelease ? 1 : -1
}

/**
 * A release date as epoch milliseconds, read as a real date rather than compared
 * as text: `2026.9.24`, `2026-09-24` and `2026-09-24T10:00:00Z` all land on the
 * same instant. A date with no time is read at 00:00 UTC, which is stated here
 * once so every caller compares the same way.
 */
export function parseReleaseDate(raw: null | string | undefined): null | number {
  const value = (raw ?? '').trim()

  if (!value) {
    return null
  }

  const dotted = value.match(/^(\d{4})[.-](\d{1,2})[.-](\d{1,2})$/)

  if (dotted) {
    const [, year, month, day] = dotted
    const time = Date.UTC(Number(year), Number(month) - 1, Number(day))

    return Number.isNaN(time) ? null : time
  }

  const time = Date.parse(value)

  return Number.isNaN(time) ? null : time
}

/** True only when both dates parse and the release is strictly newer than the build. */
export function isReleaseNewer(
  release: null | string | undefined,
  build: null | string | undefined
): boolean {
  const released = parseReleaseDate(release)
  const built = parseReleaseDate(build)

  return released !== null && built !== null && released > built
}
