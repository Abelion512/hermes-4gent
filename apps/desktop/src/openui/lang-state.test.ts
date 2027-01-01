import { afterEach, describe, expect, it } from 'vitest'

import { clearLangStates, langStateKey, readLangState, writeLangState } from './lang-state'

const PROGRAM = 'root = Form([slider])'

afterEach(() => {
  clearLangStates()
})

describe('the state a program keeps', () => {
  it('is there again after the message remounts', () => {
    // Scrolling a message out of the transcript unmounts its card; the values the reader
    // chose are read back from here when it mounts again.
    const key = langStateKey('sess-1', PROGRAM)

    writeLangState(key, { slider: 40 })

    expect(readLangState(langStateKey('sess-1', PROGRAM))).toEqual({ slider: 40 })
  })

  it('belongs to one message, not to every message in the chat', () => {
    writeLangState(langStateKey('sess-1', PROGRAM), { slider: 40 })

    expect(readLangState(langStateKey('sess-1', 'root = Form([other])'))).toEqual({})
    expect(readLangState(langStateKey('sess-2', PROGRAM))).toEqual({})
  })

  it('reads back an empty record for a message nobody has touched', () => {
    expect(readLangState(langStateKey(null, PROGRAM))).toEqual({})
  })
})
