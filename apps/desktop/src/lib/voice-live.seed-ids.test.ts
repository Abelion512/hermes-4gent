import { describe, expect, it } from 'vitest'

import { liveSeedIds, toLiveHistory } from './voice-live'

describe('liveSeedIds', () => {
  it('names the same turns toLiveHistory keeps', () => {
    const turns = [
      { id: 'm1', role: 'user' as const, text: 'halo' },
      { id: 'm2', role: 'assistant' as const, text: 'hai' },
      { id: 'm3', role: 'user' as const, text: '   ' }
    ]

    expect(toLiveHistory(turns)).toHaveLength(2)
    expect(liveSeedIds(turns)).toEqual(['m1', 'm2'])
  })

  it('drops the oldest turns past the char budget, like the seed itself', () => {
    const turns = Array.from({ length: 4 }, (_, i) => ({
      id: `m${i}`,
      role: 'user' as const,
      text: 'x'.repeat(400)
    }))

    expect(toLiveHistory(turns, 24, 1_000)).toHaveLength(2)
    expect(liveSeedIds(turns, 24, 1_000)).toEqual(['m2', 'm3'])
  })
})
