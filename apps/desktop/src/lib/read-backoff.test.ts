import { describe, expect, it } from 'vitest'

import { READ_BACKOFF_STEPS_MS, readBackoffDelayMs, ReadBackoffGate, readBackoffKey } from './read-backoff'

describe('read backoff', () => {
  it('walks 10s, 30s, 60s and stays at 60s', () => {
    expect(readBackoffDelayMs(0)).toBe(0)
    expect([1, 2, 3, 4, 5].map(readBackoffDelayMs)).toEqual([10_000, 30_000, 60_000, 60_000, 60_000])
    expect(READ_BACKOFF_STEPS_MS.at(-1)).toBe(60_000)
  })

  it('blocks a read for the earned delay and clears on success', () => {
    let now = 1_000_000
    const gate = new ReadBackoffGate(() => now)

    expect(gate.allows()).toBe(true)

    gate.fail()
    expect(gate.blockedForMs()).toBe(10_000)

    now += 9_999
    expect(gate.allows()).toBe(false)

    now += 1
    expect(gate.allows()).toBe(true)

    gate.fail()
    expect(gate.blockedForMs()).toBe(30_000)

    gate.fail()
    expect(gate.blockedForMs()).toBe(60_000)

    gate.succeed()
    expect(gate.failures).toBe(0)
    expect(gate.allows()).toBe(true)
  })

  it('gates only the boot and status endpoints, scoped by owner', () => {
    expect(readBackoffKey({ path: '/api/config' })).toBe('\u0000\u0000/api/config')
    expect(readBackoffKey({ path: '/api/config?include_defaults=false' })).toBe('\u0000\u0000/api/config')
    expect(readBackoffKey({ connectionId: 'remote-1', path: '/api/profiles', profile: 'ops' })).toBe(
      'remote-1\u0000ops\u0000/api/profiles'
    )

    // Exact paths: a sibling endpoint on the same prefix keeps its own state.
    expect(readBackoffKey({ path: '/api/config/schema' })).toBeNull()
    expect(readBackoffKey({ path: '/api/profiles/sessions' })).toBeNull()
    expect(readBackoffKey({ path: '/api/sessions/abc/messages' })).toBeNull()
  })
})
