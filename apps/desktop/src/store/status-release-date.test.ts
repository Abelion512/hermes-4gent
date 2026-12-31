import { beforeEach, describe, expect, it } from 'vitest'

import { cachedReleaseDate, forgetReleaseDate, rememberReleaseDate } from './status-release-date'

/**
 * Nothing waits for the status source: a read is started, and its answer is kept
 * for the next check. A read that never settles must not stall anything either.
 */

const flush = async () => {
  await Promise.resolve()
  await Promise.resolve()
}

describe('status release date', () => {
  beforeEach(() => {
    forgetReleaseDate()
  })

  it('starts unknown', () => {
    expect(cachedReleaseDate()).toBeNull()
  })

  it('keeps the date a read delivers, for the next check', async () => {
    rememberReleaseDate(() => Promise.resolve({ release_date: '2026.9.24' }))

    await flush()

    expect(cachedReleaseDate()).toBe('2026.9.24')
  })

  it('keeps the last known date when a read fails', async () => {
    rememberReleaseDate(() => Promise.resolve({ release_date: '2026.9.24' }))
    await flush()

    rememberReleaseDate(() => Promise.reject(new Error('offline')))
    await flush()

    expect(cachedReleaseDate()).toBe('2026.9.24')
  })

  it('returns at once when the read never settles', async () => {
    rememberReleaseDate(() => new Promise(() => undefined))

    await flush()

    expect(cachedReleaseDate()).toBeNull()
  })
})
