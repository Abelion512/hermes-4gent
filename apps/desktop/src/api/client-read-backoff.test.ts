// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from 'vitest'

import { ReadBackoffError, resetReadBackoff } from '@/lib/read-backoff'

import { hermesApi, setApiRequestConnection } from './client'

describe('background read backoff', () => {
  const originalDesktop = window.hermesDesktop

  beforeEach(() => {
    resetReadBackoff()
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
    setApiRequestConnection(null)
    resetReadBackoff()
    Object.defineProperty(window, 'hermesDesktop', { configurable: true, value: originalDesktop, writable: true })
  })

  function installMockApi(api: Mock) {
    Object.defineProperty(window, 'hermesDesktop', {
      configurable: true,
      value: { api },
      writable: true
    })
  }

  it('coalesces two simultaneous reads of one endpoint into a single request', async () => {
    const pending = Promise.withResolvers<{ ok: boolean }>()
    const api = vi.fn(() => pending.promise)
    installMockApi(api)

    const a = hermesApi<{ ok: boolean }>({ path: '/api/config' })
    const b = hermesApi<{ ok: boolean }>({ path: '/api/config' })

    expect(api).toHaveBeenCalledTimes(1)

    pending.resolve({ ok: true })
    expect(await Promise.all([a, b])).toEqual([{ ok: true }, { ok: true }])
  })

  it('refuses a background retry inside the backoff window and lets it through afterwards', async () => {
    const api = vi.fn().mockRejectedValueOnce(new Error('timed out')).mockResolvedValue({ ok: true })
    installMockApi(api)

    await expect(hermesApi({ path: '/api/profiles' })).rejects.toThrow('timed out')
    expect(api).toHaveBeenCalledTimes(1)

    // Inside the first step (10s) the gate answers without touching the transport.
    const refused = hermesApi({ path: '/api/profiles' })
    await expect(refused).rejects.toBeInstanceOf(ReadBackoffError)
    expect(api).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(10_000)
    await expect(hermesApi({ path: '/api/profiles' })).resolves.toEqual({ ok: true })
    expect(api).toHaveBeenCalledTimes(2)

    // Success cleared the sequence: the next read goes straight out.
    await expect(hermesApi({ path: '/api/profiles' })).resolves.toEqual({ ok: true })
    expect(api).toHaveBeenCalledTimes(3)
  })

  it('widens the window on repeated failures, and a user-driven read is never refused', async () => {
    const api = vi
      .fn()
      .mockRejectedValueOnce(new Error('timed out'))
      .mockRejectedValueOnce(new Error('timed out'))
      .mockResolvedValue({ ok: true })
    installMockApi(api)

    await expect(hermesApi({ path: '/api/health' })).rejects.toThrow('timed out')
    vi.advanceTimersByTime(10_000)
    await expect(hermesApi({ path: '/api/health' })).rejects.toThrow('timed out')

    // Second failure earns 30s, not another 10s.
    vi.advanceTimersByTime(29_999)
    await expect(hermesApi({ path: '/api/health' })).rejects.toBeInstanceOf(ReadBackoffError)

    // The user's own click carries `priority: 'foreground'` and always reaches the transport.
    await expect(hermesApi({ path: '/api/health', priority: 'foreground' })).resolves.toEqual({ ok: true })
  })

  it('leaves endpoints outside the boot set alone', async () => {
    const api = vi.fn().mockRejectedValueOnce(new Error('boom')).mockResolvedValue({ ok: true })
    installMockApi(api)

    await expect(hermesApi({ path: '/api/sessions/abc/messages' })).rejects.toThrow('boom')
    await expect(hermesApi({ path: '/api/sessions/abc/messages' })).resolves.toEqual({ ok: true })
    expect(api).toHaveBeenCalledTimes(2)
  })
})
