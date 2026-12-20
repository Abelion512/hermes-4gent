// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createBrowserUiPreferences } from './browser-ui-preferences'

const snapshot = { generation: 'g1', values: {} }

describe('webapp ui-preferences poll', () => {
  beforeEach(() => {
    vi.useFakeTimers()
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  function pollWith(api: ReturnType<typeof vi.fn>) {
    const bridge = createBrowserUiPreferences(api as never, null)
    const stop = bridge.onChanged?.(() => undefined)

    return () => stop?.()
  }

  it('never stacks a second read on top of one still in flight', async () => {
    const api = vi.fn(() => new Promise(() => undefined))
    const stop = pollWith(api)

    // A tick, plus the focus and visibility events a returning tab fires, all land on the open read.
    await vi.advanceTimersByTimeAsync(15_000)
    window.dispatchEvent(new Event('focus'))
    document.dispatchEvent(new Event('visibilitychange'))
    await vi.advanceTimersByTimeAsync(60_000)

    expect(api).toHaveBeenCalledTimes(1)
    stop()
  })

  it('backs off 10s, 30s, 60s after failures and starts over on success', async () => {
    const api = vi
      .fn()
      .mockRejectedValueOnce(new Error('timed out'))
      .mockRejectedValueOnce(new Error('timed out'))
      .mockRejectedValueOnce(new Error('timed out'))
      .mockResolvedValue(snapshot)
    const stop = pollWith(api)

    // First tick at the poll interval, then one attempt per earned delay: 10s, 30s, 60s.
    await vi.advanceTimersByTimeAsync(15_000)
    expect(api).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(9_999)
    expect(api).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(1)
    expect(api).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(29_999)
    expect(api).toHaveBeenCalledTimes(2)

    await vi.advanceTimersByTimeAsync(1)
    expect(api).toHaveBeenCalledTimes(3)

    await vi.advanceTimersByTimeAsync(59_999)
    expect(api).toHaveBeenCalledTimes(3)

    await vi.advanceTimersByTimeAsync(1)
    expect(api).toHaveBeenCalledTimes(4)

    // The success cleared the sequence: the next attempt is a plain poll interval away, not 60s.
    await vi.advanceTimersByTimeAsync(15_000)
    expect(api).toHaveBeenCalledTimes(5)

    stop()
  })

  it('a returning tab asks at once, but not while the store is backing off', async () => {
    const api = vi.fn().mockRejectedValueOnce(new Error('timed out')).mockResolvedValue(snapshot)
    const stop = pollWith(api)

    await vi.advanceTimersByTimeAsync(15_000)
    expect(api).toHaveBeenCalledTimes(1)

    // Inside the 10s backoff window a focus event must not add a request.
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(0)
    expect(api).toHaveBeenCalledTimes(1)

    await vi.advanceTimersByTimeAsync(10_000)
    expect(api).toHaveBeenCalledTimes(2)

    // Healthy again: coming back to the tab reads immediately.
    window.dispatchEvent(new Event('focus'))
    await vi.advanceTimersByTimeAsync(0)
    expect(api).toHaveBeenCalledTimes(3)

    stop()
  })
})
