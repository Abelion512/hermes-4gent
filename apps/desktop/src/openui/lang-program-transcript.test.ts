import { describe, expect, it } from 'vitest'

import { looksLikeProgram, programInTranscript } from './lang-program'

const PROGRAM = ['root = Col([', '  Text("Ringkasan")', '])'].join('\n')

/** The model's slip: one line of prose under an otherwise valid program. */
const ATTEMPT = `${PROGRAM}\n\nSemoga membantu.`

const PROSE = 'Berikut ringkasannya, sudah saya buatkan.'

describe('programInTranscript', () => {
  it('treats a program the library can draw as a program', () => {
    expect(looksLikeProgram(PROGRAM)).toBe(true)
    expect(programInTranscript(PROGRAM)).toBe(true)
  })

  it('treats an attempt as a program even though the strict check refuses it', () => {
    // The strict check said "not a program", so the transcript handed the whole
    // program to the markdown renderer and the reader got `root = Col([...])`
    // as paragraphs instead of the card.
    expect(looksLikeProgram(ATTEMPT)).toBe(false)
    expect(programInTranscript(ATTEMPT)).toBe(true)
  })

  it('leaves prose alone, including prose that quotes a program further down', () => {
    expect(programInTranscript(PROSE)).toBe(false)
    expect(programInTranscript(`Begini bentuknya:\n\n${PROGRAM}`)).toBe(false)
  })
})
