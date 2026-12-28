import { describe, expect, it, vi } from 'vitest'

import { releaseDateWithin } from './status-release-date'

/**
 * The update check must finish even when the status source never answers: a
 * hanging read becomes "unknown" at the deadline, never a stalled lane.
 */

describe('releaseDateWithin', () => {
  it('answers the release date when the read resolves', async () => {
    await expect(releaseDateWithin(1500, () => Promise.resolve({ release_date: '2026.9.24' }))).resolves.toBe(
      '2026.9.24'
    )
  })

  it('answers null when the read resolves without a date', async () => {
    await expect(releaseDateWithin(1500, () => Promise.resolve(null))).resolves.toBeNull()
    await expect(releaseDateWithin(1500, () => Promise.resolve({}))).resolves.toBeNull()
  })

  it('answers null when the read rejects', async () => {
    await expect(releaseDateWithin(1500, () => Promise.reject(new Error('offline')))).resolves.toBeNull()
  })

  it('gives up at the deadline when the read never settles', async () => {
    vi.useFakeTimers()

    const pending = releaseDateWithin(1500, () => new Promise(() => undefined))

    await vi.advanceTimersByTimeAsync(1499)
    let settled = false
    void pending.then(() => {
      settled = true
    })
    await Promise.resolve()

    expect(settled).toBe(false)

    await vi.advanceTimersByTimeAsync(1)

    await expect(pending).resolves.toBeNull()
    vi.useRealTimers()
  })
})
