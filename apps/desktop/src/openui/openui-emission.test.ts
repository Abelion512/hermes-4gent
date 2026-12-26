// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest'

import { agentOnlyNote, COMPOSER_AREAS, runComposerMiddleware } from '@/app/chat/composer/contrib'
import { registry } from '@/contrib/registry'

import { OPENUI_EMISSION_NOTE, openUiEmissionContribution, openUiEmissionDraft } from './openui-emission'

const setDoor = (value: null | string) => {
  window.history.replaceState({}, '', value === null ? '/' : `/?openui=${value}`)
}

afterEach(() => {
  setDoor(null)
})

describe('the emission note is opt-in', () => {
  it('leaves a send exactly as it is while the door is closed', () => {
    const draft = { text: 'kasih saran kopi' }

    expect(openUiEmissionDraft(draft)).toBe(draft)
  })

  it('adds the instruction, and keeps the typed words as the bubble', () => {
    setDoor('1')

    const draft = openUiEmissionDraft({ text: 'kasih saran kopi' })

    expect(draft.text).toBe(`kasih saran kopi${OPENUI_EMISSION_NOTE}`)
    // What the chat shows and stores is the words the user typed, not the note.
    expect(draft.userText).toBe('kasih saran kopi')
    expect(agentOnlyNote(draft)).toBe(OPENUI_EMISSION_NOTE)
  })

  it('keeps a note another middleware already added', () => {
    setDoor('1')

    const earlier = { text: 'halo bot\n\n[bot] ini Hermes', userText: 'halo bot' }
    const draft = openUiEmissionDraft(earlier)

    expect(draft.text).toBe(`halo bot\n\n[bot] ini Hermes${OPENUI_EMISSION_NOTE}`)
    expect(draft.userText).toBe('halo bot')
  })

  it('leaves a command and an empty send alone, even with the door open', () => {
    setDoor('1')

    const command = { text: '/compact' }

    expect(openUiEmissionDraft(command)).toBe(command)
    expect(openUiEmissionDraft({ text: '   ' }).text).toBe('   ')
  })
})

describe('the contribution reaches the composer chain only where the door is open', () => {
  it('is absent while the door is closed', async () => {
    const dispose = registry.registerMany([openUiEmissionContribution])

    try {
      const draft = { text: 'kasih saran kopi' }

      expect(registry.getArea(COMPOSER_AREAS.middleware)).toHaveLength(0)
      expect(await runComposerMiddleware(draft)).toBe(draft)
    } finally {
      dispose()
    }
  })

  it('rides the chain as an agent-only note once opted in', async () => {
    setDoor('1')
    const dispose = registry.registerMany([openUiEmissionContribution])

    try {
      const draft = await runComposerMiddleware({ text: 'kasih saran kopi' })

      expect(draft?.text).toBe(`kasih saran kopi${OPENUI_EMISSION_NOTE}`)
      expect(draft?.userText).toBe('kasih saran kopi')
    } finally {
      dispose()
    }
  })
})
