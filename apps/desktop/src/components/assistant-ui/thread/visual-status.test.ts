import { describe, expect, it } from 'vitest'

import { statusProgram } from './visual-status'

describe('visual status', () => {
  it('draws the label as one caption and nothing else', () => {
    expect(statusProgram('Thinking')).toBe('root = Caption("Thinking")')
  })

  it('draws nothing when there is no label', () => {
    expect(statusProgram('   ')).toBeNull()
  })
})
