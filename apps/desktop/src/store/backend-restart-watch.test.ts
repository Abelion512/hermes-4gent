import { describe, expect, it } from 'vitest'

import { BACKEND_DOWN_SETTLE_MS } from '@/lib/backend-restart-policy'

import {
  type BackendRestartWatchState,
  dismissBackendRestartPrompt,
  initialBackendRestartWatch,
  stepBackendRestartWatch
} from './backend-restart-watch'

const T0 = 1_000_000
const base = { connected: false, turnRunning: false, restarting: false }

const down = (overrides: Partial<BackendRestartWatchState> = {}): BackendRestartWatchState => ({
  owner: null,
  downSince: T0,
  attempts: 0,
  promptOpen: false,
  dismissed: false,
  ...overrides
})

describe('backend restart watch', () => {
  it('records when the outage began and does nothing inside the settle window', () => {
    const first = stepBackendRestartWatch(initialBackendRestartWatch, { ...base, now: T0 })

    expect(first.action).toBe('none')
    expect(first.state.downSince).toBe(T0)

    const next = stepBackendRestartWatch(first.state, { ...base, now: T0 + 1_000 })

    expect(next.action).toBe('none')
    expect(next.state).toBe(first.state)
  })

  it('restarts once the settle window has passed', () => {
    const step = stepBackendRestartWatch(down(), { ...base, now: T0 + BACKEND_DOWN_SETTLE_MS })

    expect(step.action).toBe('restart')
    expect(step.state.attempts).toBe(1)
  })

  it('does not start a restart while one is in flight', () => {
    const step = stepBackendRestartWatch(down(), {
      ...base,
      restarting: true,
      now: T0 + BACKEND_DOWN_SETTLE_MS
    })

    expect(step.action).toBe('none')
    expect(step.state.attempts).toBe(0)
  })

  it('asks instead of restarting while a turn runs', () => {
    const step = stepBackendRestartWatch(down(), {
      ...base,
      turnRunning: true,
      now: T0 + BACKEND_DOWN_SETTLE_MS
    })

    expect(step.action).toBe('ask')
    expect(step.state.promptOpen).toBe(true)
    expect(step.state.attempts).toBe(0)
  })

  it('asks once when the automatic attempts are spent, then stays quiet', () => {
    const asked = stepBackendRestartWatch(down({ attempts: 2 }), {
      ...base,
      now: T0 + BACKEND_DOWN_SETTLE_MS
    })

    expect(asked.action).toBe('ask')

    const again = stepBackendRestartWatch(asked.state, { ...base, now: T0 + BACKEND_DOWN_SETTLE_MS + 5_000 })

    expect(again.action).toBe('none')
    expect(again.state).toBe(asked.state)
  })

  it('takes "not now" for an answer for the rest of the outage', () => {
    const dismissed = dismissBackendRestartPrompt(down({ attempts: 2 }))
    const step = stepBackendRestartWatch(dismissed, { ...base, now: T0 + BACKEND_DOWN_SETTLE_MS })

    expect(step.action).toBe('none')
    expect(step.state.promptOpen).toBe(false)
  })

  it('clears the outage, its attempts and the dismissal when the backend answers again', () => {
    const step = stepBackendRestartWatch(dismissBackendRestartPrompt(down({ attempts: 2 })), {
      ...base,
      connected: true,
      now: T0 + 60_000
    })

    expect(step.action).toBe('none')
    expect(step.state).toEqual(initialBackendRestartWatch)
  })
})

describe('an outage belongs to one connection', () => {
  it("does not spend the last backend's attempts on the one the user switched to", () => {
    const a = { ...down({ attempts: 1 }), owner: 'conn-a' }

    // The user switches to a backend that has never connected; it is down too, from now.
    const switched = stepBackendRestartWatch(a, { ...base, now: T0 + 60_000, owner: 'conn-b' })

    expect(switched.action).toBe('none')
    expect(switched.state.owner).toBe('conn-b')
    expect(switched.state.attempts).toBe(0)
    expect(switched.state.downSince).toBe(T0 + 60_000)
  })

  it('clears the outage of the connection the user left', () => {
    const a = { ...down({ dismissed: true }), owner: 'conn-a' }

    const switched = stepBackendRestartWatch(a, {
      connected: true,
      turnRunning: false,
      restarting: false,
      now: T0 + 1_000,
      owner: 'conn-b'
    })

    expect(switched.state).toEqual({ ...initialBackendRestartWatch, owner: 'conn-b' })
  })
})
