import { describe, expect, it } from 'vitest'

import { voiceFinishedNote } from './voice-progress'

describe('voiceFinishedNote', () => {
  it('says a failed turn did not finish, and never that it is done', () => {
    const note = voiceFinishedNote(null, true, true)

    expect(note).toContain('did NOT finish')
    expect(note).toContain('nothing was completed')
    expect(note).not.toContain('the task is finished')
  })

  it('keeps the failure when the turn had said something before it failed', () => {
    const note = voiceFinishedNote('I will prepare a few new voices.', true, true)

    expect(note).toContain('did NOT finish')
    expect(note).not.toContain('its result was already said')
  })

  it('still reports a finished turn with no result as finished', () => {
    expect(voiceFinishedNote(null)).toContain('the task is finished; there was no result to say')
  })

  it('still reports a finished turn with a result as done', () => {
    expect(voiceFinishedNote('Booked for Thursday at 7.')).toContain(
      'the task is finished and its result was already said'
    )
  })
})
