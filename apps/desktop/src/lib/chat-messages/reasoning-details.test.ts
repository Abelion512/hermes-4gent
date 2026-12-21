import { describe, expect, it } from 'vitest'

import type { SessionMessage } from '@/types/hermes'

import { toChatMessages } from './hydration'
import { reasoningTextFromDetails } from './parts'

describe('reasoning-details display text', () => {
  it('extracts prose from decoded or serialized envelopes without exposing opaque fields', () => {
    const details = [
      { type: 'reasoning.summary', summary: 'Check the inputs.', signature: 'opaque-token' },
      { type: 'thinking', thinking: '', signature: 'opaque-token-2' },
      { type: 'redacted_thinking', data: 'encrypted-replay-data' },
      { type: 'reasoning.text', text: 'Return the result.' }
    ]

    for (const value of [details, JSON.stringify(details)]) {
      const text = reasoningTextFromDetails(value)

      expect(text).toBe('Check the inputs.\n\nReturn the result.')
      expect(text).not.toContain('opaque-token')
      expect(text).not.toContain('encrypted-replay-data')
    }

    expect(reasoningTextFromDetails('Plain persisted reasoning.')).toBe('Plain persisted reasoning.')
    expect(reasoningTextFromDetails('[{"type":"thinking","thinking":"truncated"')).toBe('')
  })

  it('hydrates only extracted reasoning text and preserves canonical-field precedence', () => {
    const reasoningParts = (message: Partial<SessionMessage>): string[] =>
      toChatMessages([{ role: 'assistant', content: 'Answer.', ...message } as SessionMessage])
        .flatMap(item => item.parts)
        .filter(part => part.type === 'reasoning')
        .map(part => (part as { text: string }).text)

    expect(reasoningParts({ reasoning_details: [{ type: 'thinking', signature: 'opaque-only' }] })).toEqual([])
    expect(
      reasoningParts({ reasoning_details: JSON.stringify([{ type: 'thinking', thinking: 'Visible thought.' }]) })
    ).toEqual(['Visible thought.'])
    expect(
      reasoningParts({
        reasoning: 'Canonical reasoning.',
        reasoning_details: JSON.stringify([{ type: 'thinking', thinking: 'Fallback reasoning.' }])
      })
    ).toEqual(['Canonical reasoning.'])
  })

  it('marks a history row whose reasoning the page left out as on demand', () => {
    const partsOf = (message: Partial<SessionMessage>) =>
      toChatMessages([{ content: 'Answer.', role: 'assistant', ...message } as SessionMessage])[0].parts

    // The gateway's marker: this row HAS a thought, the page just did not ship it.
    const marked = partsOf({ display_metadata: { has_reasoning: true } as SessionMessage['display_metadata'] })
    const reasoningParts = marked.filter(part => part.type === 'reasoning')

    expect(reasoningParts).toHaveLength(1)
    expect(reasoningParts[0]).toMatchObject({ reasoningOnDemand: true, text: '' })

    // Reasoning that did arrive renders as before, with no fetch behind it.
    const withText = partsOf({ reasoning: 'Visible thought.' })
    const arrived = withText.find(part => part.type === 'reasoning')

    expect(arrived).toMatchObject({ text: 'Visible thought.' })
    expect(arrived).not.toHaveProperty('reasoningOnDemand')

    // No marker, no block: a row with no reasoning must not offer an empty Thinking row.
    expect(partsOf({}).filter(part => part.type === 'reasoning')).toHaveLength(0)
  })

  it('hydrates a history row that carries no reasoning at all', () => {
    // A transcript page omits reasoning unless it was asked for (the gateway's
    // include_reasoning), so the common case is a row with none of the three
    // fields: the answer still renders, and nothing invents a reasoning part.
    const [item] = toChatMessages([{ content: 'Answer.', role: 'assistant' } as SessionMessage])

    expect(item.parts.filter(part => part.type === 'reasoning')).toEqual([])
    expect(item.parts.map(part => (part as { text?: string }).text)).toContain('Answer.')
  })

  it('hydrates an opaque carrier and a decodable envelope side by side without leaking either', () => {
    const reasoningParts = (message: Partial<SessionMessage>): string[] =>
      toChatMessages([{ role: 'assistant', content: 'Answer.', ...message } as SessionMessage])
        .flatMap(item => item.parts)
        .filter(part => part.type === 'reasoning')
        .map(part => (part as { text: string }).text)

    // The #126588 DirectSDK carrier: signed thinking with empty plaintext,
    // native text blocks and a projection that repeat the public answer.
    const carrier = JSON.stringify([
      {
        type: 'claude-subscription-directsdk-experimental.native_assistant',
        version: 1,
        messages: [
          {
            content: [
              { type: 'thinking', thinking: '', signature: 'sigside' },
              { type: 'text', text: 'Answer A' }
            ]
          }
        ],
        projection: { content: 'Answer A', tool_calls: [] }
      }
    ])

    const envelope = JSON.stringify([
      { type: 'reasoning.summary', summary: 'Checked the lock.' },
      { type: 'reasoning.text', text: 'Return the result.' }
    ])

    expect(reasoningParts({ reasoning_details: carrier })).toEqual([])
    expect(reasoningParts({ reasoning_details: envelope })).toEqual(['Checked the lock.\n\nReturn the result.'])
  })
})

describe('reasoning on demand reaches the fetch', () => {
  it('stamps the stored row on the on-demand reasoning part', () => {
    // The exact shape a history page sends: the gateway dropped the reasoning, the row is marked,
    // and the row id is the only thing the fetch behind the Thinking block can use.
    const [message] = toChatMessages([
      {
        role: 'assistant',
        content: 'Answer.',
        row_id: 412,
        display_metadata: { has_reasoning: true }
      } as SessionMessage
    ])

    const part = message.parts.find(candidate => candidate.type === 'reasoning') as
      | { reasoningOnDemand?: true; sourceRowId?: number }
      | undefined

    expect(part?.reasoningOnDemand).toBe(true)
    expect(part?.sourceRowId).toBe(412)
  })
})
