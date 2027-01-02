import { describe, expect, it } from 'vitest'

import { emptyProgram } from './visual-empty'

describe('visual empty state', () => {
  it('draws a heading and one line through the library', () => {
    expect(emptyProgram('Halo', 'Tanya apa saja')).toBe(
      'title = Title("Halo", "lg")\nhint = Caption("Tanya apa saja")\nroot = Col([title, hint], 2)'
    )
  })

  it('keeps a lone line alone, and draws nothing without words', () => {
    expect(emptyProgram('Halo', '  ')).toBe('title = Title("Halo", "lg")\nroot = Col([title], 2)')
    expect(emptyProgram('', '')).toBeNull()
  })
})
