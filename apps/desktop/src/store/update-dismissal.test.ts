// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import { clearDismissal, dismissUpdate, isUpdateDismissed, offeredVersion } from './update-dismissal'

/**
 * "Maybe later" is remembered per target and per version: the same offer never
 * returns after a restart, and a newer offer always asks.
 */

describe('offeredVersion', () => {
  it('names the version the card is offering', () => {
    expect(offeredVersion({ targetSha: 'backend:1.0.3', latestTag: 'v1.0.3' })).toBe('backend:1.0.3')
    expect(offeredVersion({ latestTag: 'v1.0.3' })).toBe('v1.0.3')
    expect(offeredVersion({ sourceVersion: '1.0.3' })).toBe('1.0.3')
  })

  it('is null when the status names no version', () => {
    expect(offeredVersion(null)).toBeNull()
    expect(offeredVersion({})).toBeNull()
    expect(offeredVersion({ latestTag: '  ' })).toBeNull()
  })
})

describe('dismissal', () => {
  beforeEach(() => {
    localStorage.clear()
  })

  it('remembers the version that was dismissed', () => {
    dismissUpdate('backend', 'backend:1.0.3')

    expect(isUpdateDismissed('backend', 'backend:1.0.3')).toBe(true)
  })

  it('asks again when the offered version changes', () => {
    dismissUpdate('backend', 'backend:1.0.3')

    expect(isUpdateDismissed('backend', 'backend:1.0.4')).toBe(false)
  })

  it('keeps the two targets apart', () => {
    dismissUpdate('backend', 'backend:1.0.3')

    expect(isUpdateDismissed('client', 'backend:1.0.3')).toBe(false)
  })

  it('never dismisses an offer that names no version', () => {
    dismissUpdate('backend', null)

    expect(isUpdateDismissed('backend', null)).toBe(false)
  })

  it('forgets a target when the owner asks to see it again', () => {
    dismissUpdate('backend', 'backend:1.0.3')
    clearDismissal('backend')

    expect(isUpdateDismissed('backend', 'backend:1.0.3')).toBe(false)
  })
})
