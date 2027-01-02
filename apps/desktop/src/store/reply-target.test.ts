import { describe, expect, it } from 'vitest'

import { PROGRAM_EXCERPT, replyExcerpt } from './reply-target'

const PROGRAM = ['root = Col([', '  Text("secApa")', '])'].join('\n')

describe('replyExcerpt', () => {
  it('quotes a program as a label instead of its source', () => {
    expect(replyExcerpt(PROGRAM)).toBe(PROGRAM_EXCERPT)
  })

  it('quotes an attempt at a program the same way', () => {
    expect(replyExcerpt(`${PROGRAM}\n\nSemoga membantu.`)).toBe(PROGRAM_EXCERPT)
  })

  it('still quotes prose, flattened to one line', () => {
    expect(replyExcerpt('  dua   baris\nkedua  ')).toBe('dua baris kedua')
  })
})
