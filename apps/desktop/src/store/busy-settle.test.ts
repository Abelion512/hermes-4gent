import { describe, expect, it } from 'vitest'

import { BUSY_SETTLE_MAX_MS, busySettleAction } from './session-states'

describe('busySettleAction', () => {
  it('settles a busy claim once the backend reports the turn is gone', () => {
    expect(busySettleAction('ended', 0)).toBe('settle')
    expect(busySettleAction('ended', BUSY_SETTLE_MAX_MS - 1)).toBe('settle')
  })

  it('keeps probing while the turn still exists or the answer is unknown', () => {
    expect(busySettleAction('running', 1_000)).toBe('keep')
    expect(busySettleAction('unknown', 1_000)).toBe('keep')
  })

  it('expires the probe at the ceiling instead of running forever', () => {
    expect(busySettleAction('running', BUSY_SETTLE_MAX_MS)).toBe('expire')
    expect(busySettleAction('unknown', BUSY_SETTLE_MAX_MS + 1)).toBe('expire')
  })
})
