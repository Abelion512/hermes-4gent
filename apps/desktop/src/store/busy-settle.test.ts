// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { ClientSessionState } from '@/app/types'
import { createClientSessionState } from '@/lib/chat-runtime'

import { $activeSessionId } from './session'
import {
  $sessionStates,
  BUSY_SETTLE_MAX_MS,
  BUSY_SETTLE_POLL_MS,
  busySettleAction,
  clearAllSessionStates,
  dropSessionState,
  publishSessionState,
  setLiveTurnBackend
} from './session-states'

const RUNTIME = 'rt-busy-settle'

function busy(mark: number): ClientSessionState {
  return {
    ...createClientSessionState('stored-busy-settle'),
    awaitingResponse: true,
    busy: true,
    turnLive: true,
    turnStartedAt: mark
  }
}

/** A backend that keeps reporting the turn exactly as told. */
function backend(status: 'working' | 'ended') {
  return vi.fn(async () => ({ sessions: status === 'ended' ? [] : [{ id: RUNTIME, status }] }))
}

describe('busySettleAction', () => {
  it('settles a busy claim once the backend reports the turn is gone', () => {
    expect(busySettleAction('ended', 0)).toBe('settle')
    expect(busySettleAction('ended', BUSY_SETTLE_MAX_MS - 1)).toBe('settle')
  })

  it('settles on an ended answer that lands at or after the ceiling', () => {
    // The stale claim this probe exists for: the terminal publish was lost and
    // the answer about that turn arrives late. It is still authoritative.
    expect(busySettleAction('ended', BUSY_SETTLE_MAX_MS)).toBe('settle')
    expect(busySettleAction('ended', BUSY_SETTLE_MAX_MS + 1)).toBe('settle')
  })

  it('keeps probing while the turn still exists or the answer is unknown', () => {
    expect(busySettleAction('running', 1_000)).toBe('keep')
    expect(busySettleAction('unknown', 1_000)).toBe('keep')
  })

  it('expires a turn it cannot confirm at the ceiling', () => {
    expect(busySettleAction('running', BUSY_SETTLE_MAX_MS)).toBe('expire')
    expect(busySettleAction('unknown', BUSY_SETTLE_MAX_MS + 1)).toBe('expire')
  })
})

describe('busy settle probe', () => {
  let release: () => void = () => undefined

  beforeEach(() => {
    vi.useFakeTimers()
    clearAllSessionStates()
    // The probe routes through the session's owner, like every other check.
    $activeSessionId.set(RUNTIME)
  })

  afterEach(() => {
    release()
    release = () => undefined
    vi.runOnlyPendingTimers()
    vi.useRealTimers()
    clearAllSessionStates()
    $activeSessionId.set(null)
  })

  it('settles a claim whose terminal publish never arrived', async () => {
    publishSessionState(RUNTIME, busy(1))
    release = setLiveTurnBackend({ request: backend('ended') as never })

    await vi.advanceTimersByTimeAsync(BUSY_SETTLE_POLL_MS)

    const settled = $sessionStates.get()[RUNTIME]

    expect(settled?.busy).toBe(false)
    expect(settled?.awaitingResponse).toBe(false)
    expect(settled?.turnLive).toBe(false)
    expect(settled?.turnStartedAt).toBeNull()
  })

  it('keeps a turn the backend still reports', async () => {
    publishSessionState(RUNTIME, busy(1))
    release = setLiveTurnBackend({ request: backend('working') as never })

    await vi.advanceTimersByTimeAsync(BUSY_SETTLE_POLL_MS)

    expect($sessionStates.get()[RUNTIME]?.busy).toBe(true)
  })

  it('bounds one claim instead of renewing the window on every publish', async () => {
    publishSessionState(RUNTIME, busy(1))
    const probe = backend('working')

    release = setLiveTurnBackend({ request: probe as never })

    // Stream traffic for the whole ceiling: the probe must not restart.
    for (let elapsed = 0; elapsed < BUSY_SETTLE_MAX_MS; elapsed += BUSY_SETTLE_POLL_MS) {
      publishSessionState(RUNTIME, busy(1))
      await vi.advanceTimersByTimeAsync(BUSY_SETTLE_POLL_MS)
    }

    expect(probe).toHaveBeenCalledTimes(BUSY_SETTLE_MAX_MS / BUSY_SETTLE_POLL_MS)

    // Expired: no further probes while the same claim keeps publishing.
    const afterCeiling = probe.mock.calls.length

    publishSessionState(RUNTIME, busy(1))
    await vi.advanceTimersByTimeAsync(BUSY_SETTLE_POLL_MS * 4)

    expect(probe.mock.calls.length).toBe(afterCeiling)
    expect($sessionStates.get()[RUNTIME]?.busy).toBe(true)
  })

  it('does not settle a newer turn with the previous turn answer', async () => {
    publishSessionState(RUNTIME, busy(1))
    let answer: (verdict: { sessions: { id: string; status: string }[] }) => void = () => undefined

    const request = vi.fn(
      () =>
        new Promise<{ sessions: { id: string; status: string }[] }>(resolve => {
          answer = resolve
        })
    )

    release = setLiveTurnBackend({ request: request as never })

    await vi.advanceTimersByTimeAsync(BUSY_SETTLE_POLL_MS)

    // A new turn on the same runtime takes the claim while the old answer is in flight.
    publishSessionState(RUNTIME, { ...busy(2), awaitingResponse: false })
    publishSessionState(RUNTIME, busy(2))
    answer({ sessions: [] })
    await vi.advanceTimersByTimeAsync(0)

    expect($sessionStates.get()[RUNTIME]?.busy).toBe(true)
    expect($sessionStates.get()[RUNTIME]?.turnStartedAt).toBe(2)
  })

  it('stops probing a runtime that was dropped', async () => {
    publishSessionState(RUNTIME, busy(1))
    const probe = backend('working')

    release = setLiveTurnBackend({ request: probe as never })
    dropSessionState(RUNTIME)
    await vi.advanceTimersByTimeAsync(BUSY_SETTLE_POLL_MS * 4)

    expect(probe).not.toHaveBeenCalled()
  })
})
