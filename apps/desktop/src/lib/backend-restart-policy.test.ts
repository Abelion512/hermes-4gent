import { describe, expect, it } from 'vitest'

import {
  AUTO_RESTART_ATTEMPT_LIMIT,
  autoRestartBackoffMs,
  BACKEND_DOWN_SETTLE_MS,
  backendRestartAction,
  type BackendRestartInput
} from './backend-restart-policy'

const down = (overrides: Partial<BackendRestartInput> = {}): BackendRestartInput => ({
  connected: false,
  downForMs: BACKEND_DOWN_SETTLE_MS,
  attempts: 0,
  restarting: false,
  turnRunning: false,
  ...overrides
})

describe('backend restart policy', () => {
  it('leaves a connected backend alone', () => {
    expect(backendRestartAction(down({ connected: true, downForMs: 600_000 }))).toBe('idle')
  })

  it('does not start a second restart while one is in flight', () => {
    expect(backendRestartAction(down({ restarting: true }))).toBe('idle')
  })

  it('waits out a blip shorter than the settle window', () => {
    expect(backendRestartAction(down({ downForMs: BACKEND_DOWN_SETTLE_MS - 1 }))).toBe('wait')
  })

  it('restarts a backend that stays gone for the whole settle window', () => {
    expect(backendRestartAction(down())).toBe('restart')
  })

  it('never restarts automatically while a turn is running', () => {
    expect(backendRestartAction(down({ turnRunning: true }))).toBe('ask')
  })

  it('asks instead of restarting once the automatic attempts are spent', () => {
    expect(backendRestartAction(down({ attempts: AUTO_RESTART_ATTEMPT_LIMIT }))).toBe('ask')
    expect(backendRestartAction(down({ attempts: AUTO_RESTART_ATTEMPT_LIMIT + 3 }))).toBe('ask')
  })

  it('waits out the backoff before the second automatic attempt', () => {
    const firstBackoff = autoRestartBackoffMs(1)

    expect(firstBackoff).toBeGreaterThan(0)
    expect(backendRestartAction(down({ attempts: 1, downForMs: BACKEND_DOWN_SETTLE_MS }))).toBe('wait')
    expect(backendRestartAction(down({ attempts: 1, downForMs: BACKEND_DOWN_SETTLE_MS + firstBackoff }))).toBe(
      'restart'
    )
  })

  it('retries the first attempt immediately: the process is already down', () => {
    expect(autoRestartBackoffMs(0)).toBe(0)
  })
})
