import { describe, expect, it } from 'vitest'

import { UI_FEEDBACK_COLUMNS, uiFeedbackBlock } from './ui-feedback-block'

const LIST = [
  '1 Jan 17:00 · bad/layout · – · fixed · #114 · header nutupin tabel · ditutup 1 Jan 18:00',
  '1 Jan 16:00 · bad/gambar · #3 · in_progress · agen-ui · foto ketiga blur',
  '1 Jan 15:00 · bad/lambat · – · queued · – · –'
]

const STATS = [
  'claude-x: ok 3 · bad 2 · bad 40%',
  'per status: queued 1 · in_progress 1 · fixed 1 · wontfix 0',
  'tag terbanyak: layout 2, gambar 1'
]

describe('uiFeedbackBlock', () => {
  it('heads a list and holds every column in one place', () => {
    const [header, ...rows] = uiFeedbackBlock(LIST, 'list').split('\n')

    for (const column of UI_FEEDBACK_COLUMNS) {
      expect(header).toContain(column)
    }

    // Every line starts its second column at the same offset: that is what the padding buys.
    const offsets = new Set([header, ...rows].map(line => line.indexOf(' · ')))
    expect(offsets.size).toBe(1)
    expect(rows).toHaveLength(LIST.length)
  })

  it('keeps a note that holds the separator in the note column', () => {
    const rows = [
      '1 Jan 17:00 · bad/layout · – · queued · – · header · nutupin tabel',
      '1 Jan 16:00 · bad/gambar · – · queued · – · foto blur'
    ]

    expect(uiFeedbackBlock(rows, 'list').split('\n')[1]).toContain('header · nutupin tabel')
  })

  it('leaves one verdict and the stats blocks exactly as the gateway wrote them', () => {
    expect(uiFeedbackBlock(['feedback sent · ok'], 'ok')).toBe('feedback sent · ok')
    expect(uiFeedbackBlock(STATS, 'stats')).toBe(STATS.join('\n'))
  })

  it('answers nothing for no lines', () => {
    expect(uiFeedbackBlock([], 'list')).toBe('')
  })
})
