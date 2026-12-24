import { describe, expect, it } from 'vitest'

import { voiceFailedNote, voiceFinishedNote, voiceUnfinishedNote } from './voice-progress'

// A turn's own boundary decides what the voice may claim: a failed turn has no result, and a turn
// with neither a result nor a tool step has nothing to report. Both used to reach the voice as
// "the task is finished", and the model filled the gap with a result it had never produced.

describe('voiceFinishedNote', () => {
  it('gives the failure note instead of a finish claim for a failed turn', () => {
    const note = voiceFinishedNote(null, true, true)

    expect(note).toBe(voiceFailedNote())
    expect(note).toMatch(/stopped before it was done/)
    expect(note).not.toMatch(/finished/i)
  })

  it('never wraps a failed turn\'s words as the finished result', () => {
    expect(voiceFinishedNote('I set up three new voices for you.', true, true)).toBe(voiceFailedNote())
  })

  it('says a finished task left no result to repeat, without inviting an invented one', () => {
    const note = voiceFinishedNote(null)

    expect(note).toMatch(/left no result to repeat/)
    expect(note).toMatch(/never invent a result/)
  })

  it('still carries the result of a turn that finished', () => {
    const note = voiceFinishedNote('Rome is warmer today at 24 degrees. Lisbon is at 22.')

    expect(note).toContain('"Rome is warmer today at 24 degrees."')
    expect(note).toMatch(/the task is finished and its result was already said to the user/)
  })
})

describe('voiceUnfinishedNote', () => {
  it('nudges that nothing was done, in both languages the user speaks', () => {
    const note = voiceUnfinishedNote()

    expect(note).toMatch(/nothing was done yet/)
    expect(note).toMatch(/Tugasnya belum dikerjakan/)
    expect(note).not.toMatch(/finished/i)
  })
})
