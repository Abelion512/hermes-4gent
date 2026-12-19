// @vitest-environment jsdom
import { describe, expect, it, vi } from 'vitest'

import type { VoiceLiveTransport } from '@/lib/voice-live'

import { LiveFinishedNote } from './live-voice-finished-note'

function harness() {
  const think = vi.fn()
  const session = { think } as unknown as VoiceLiveTransport
  const note = new LiveFinishedNote({ session: () => session, delegating: () => false, floorFree: () => true })

  return { note, session, think }
}

describe('LiveFinishedNote', () => {
  it('tells the voice a failed turn failed, not that it finished', () => {
    const { note, session, think } = harness()

    note.schedule(session, 'd1', null, true)
    note.send()

    expect(think).toHaveBeenCalledTimes(1)
    const [delegationId, text] = think.mock.calls[0]

    expect(delegationId).toBe('d1')
    expect(text).toContain('did NOT finish')
    expect(text).not.toContain('the task is finished')
  })

  it('keeps the failure even when the turn had text before it failed', () => {
    const { note, session, think } = harness()

    note.schedule(session, 'd1', 'I will prepare a few voices.', true)
    note.send()

    expect(think.mock.calls[0][1]).toContain('did NOT finish')
  })

  it('keeps the finished note for a turn that did not fail', () => {
    const { note, session, think } = harness()

    note.schedule(session, 'd1', null)
    note.send()

    expect(think.mock.calls[0][1]).toContain('the task is finished; there was no result to say')
  })
})
