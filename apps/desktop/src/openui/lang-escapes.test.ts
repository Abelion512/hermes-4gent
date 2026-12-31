import { describe, expect, it } from 'vitest'

import { unescapeLangStrings } from './lang-escapes'

describe('program string escapes', () => {
  it('turns newline, tab and quote escapes into the characters they stand for', () => {
    expect(unescapeLangStrings('root = Markdown("a\\nb")')).toBe('root = Markdown("a\nb")')
    expect(unescapeLangStrings('root = Markdown("a\\tb")')).toBe('root = Markdown("a\tb")')
    expect(unescapeLangStrings('root = Markdown("say \\"hi\\"")')).toBe('root = Markdown("say "hi"")')
    expect(unescapeLangStrings('root = Markdown("back\\\\slash")')).toBe('root = Markdown("back\\slash")')
  })

  it('keeps a quote escape when the text goes back to the parser', () => {
    // Unescaping it produced `Markdown("say "hi"")`: an invalid string whose content after the
    // quote was lost. The parser needs the escape to find the string's end.
    expect(unescapeLangStrings('root = Markdown("say \\"hi\\"")', { keepQuoteEscapes: true })).toBe(
      'root = Markdown("say \\"hi\\"")'
    )
    expect(unescapeLangStrings('root = Markdown("a\\nb")', { keepQuoteEscapes: true })).toBe('root = Markdown("a\nb")')
  })

  it('leaves everything outside a string alone', () => {
    const program = 'root = Col([a], 2)\na = Text("x")'
    expect(unescapeLangStrings(program)).toBe(program)
    expect(unescapeLangStrings('$path = "C:\\\\tmp"')).toBe('$path = "C:\\tmp"')
  })

  it('keeps an escape it does not know instead of dropping it', () => {
    expect(unescapeLangStrings('root = Text("a\\qb")')).toBe('root = Text("a\\qb")')
  })
})
