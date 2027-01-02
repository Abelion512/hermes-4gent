import { describe, expect, it } from 'vitest'

import { compareVersions, isReleaseNewer, parseReleaseDate, parseVersion } from './version-compare'

/**
 * The cases that decide whether an update dialog may appear: a value nobody can
 * parse is "not known" and never "newer", dates are compared as instants rather
 * than as text, and an equal date is not a newer release.
 */

describe('parseVersion', () => {
  it('reads a plain release', () => {
    expect(parseVersion('1.0.3')).toEqual({ core: [1, 0, 3], prerelease: null, valid: true })
    expect(parseVersion('v1.0.3')).toEqual({ core: [1, 0, 3], prerelease: null, valid: true })
  })

  it('refuses the values that carry no version', () => {
    for (const raw of ['unknown', '', '   ', null, undefined]) {
      expect(parseVersion(raw).valid).toBe(false)
    }
  })

  it('refuses a git build tag instead of guessing a version out of it', () => {
    expect(parseVersion('git.cb8693f.dirty').valid).toBe(false)
    expect(parseVersion('cb8693f').valid).toBe(false)
  })

  it('keeps a pre-release tag', () => {
    expect(parseVersion('1.2.0-beta.1')).toEqual({ core: [1, 2, 0], prerelease: 'beta.1', valid: true })
  })

  it('accepts different segment counts', () => {
    expect(parseVersion('1').core).toEqual([1])
    expect(parseVersion('1.2.3.4').core).toEqual([1, 2, 3, 4])
  })
})

describe('compareVersions', () => {
  it('orders releases by their numbers, not their text', () => {
    expect(compareVersions('1.0.10', '1.0.9')).toBe(1)
    expect(compareVersions('1.0.9', '1.0.10')).toBe(-1)
    expect(compareVersions('2.0.0', '1.99.99')).toBe(1)
  })

  it('treats a missing segment as zero', () => {
    expect(compareVersions('1.2', '1.2.0')).toBe(0)
    expect(compareVersions('1.2.1', '1.2')).toBe(1)
  })

  it('puts a pre-release before its release', () => {
    expect(compareVersions('1.2.0-beta.1', '1.2.0')).toBe(-1)
    expect(compareVersions('1.2.0', '1.2.0-beta.1')).toBe(1)
  })

  it('answers null - not zero - when either side is unreadable', () => {
    expect(compareVersions('unknown', '1.0.3')).toBeNull()
    expect(compareVersions('1.0.3', 'git.cb8693f.dirty')).toBeNull()
  })
})

describe('parseReleaseDate', () => {
  it('reads the backend date format and an ISO date as the same instant', () => {
    expect(parseReleaseDate('2026.9.24')).toBe(Date.UTC(2026, 8, 24))
    expect(parseReleaseDate('2026-09-24')).toBe(Date.UTC(2026, 8, 24))
    expect(parseReleaseDate('2026-09-24T00:00:00Z')).toBe(Date.UTC(2026, 8, 24))
  })

  it('answers null for a value that is not a date', () => {
    expect(parseReleaseDate('unknown')).toBeNull()
    expect(parseReleaseDate('')).toBeNull()
    expect(parseReleaseDate(null)).toBeNull()
  })
})

describe('isReleaseNewer', () => {
  it('is true only when the release date is strictly later than the build', () => {
    expect(isReleaseNewer('2026-09-25', '2026-09-24')).toBe(true)
    expect(isReleaseNewer('2026.9.24', '2026-09-24')).toBe(false)
    expect(isReleaseNewer('2026-09-23', '2026-09-24')).toBe(false)
  })

  it('is false when either date cannot be read', () => {
    expect(isReleaseNewer('unknown', '2026-09-24')).toBe(false)
    expect(isReleaseNewer('2026-09-25', null)).toBe(false)
  })
})
