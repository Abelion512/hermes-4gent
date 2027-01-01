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

  it('keeps a quote or a backslash escape when the text goes back to the parser', () => {
    // The card hands this text to the parser, so a quote that stayed escaped has to stay escaped:
    // unescaped it ends the string it sits in and the program can no longer be read.
    expect(unescapeLangStrings('root = Markdown("say \\"hi\\"")', { keepQuoteEscapes: true })).toBe(
      'root = Markdown("say \\"hi\\"")'
    )
    expect(unescapeLangStrings('root = Markdown("back\\\\slash")', { keepQuoteEscapes: true })).toBe(
      'root = Markdown("back\\\\slash")'
    )
    // Everything else is still resolved: only the escapes that change the shape of the program are kept.
    expect(unescapeLangStrings('root = Markdown("a\\nb")', { keepQuoteEscapes: true })).toBe('root = Markdown("a\nb")')
  })

  it('keeps an escape it does not know instead of dropping it', () => {
    expect(unescapeLangStrings('root = Text("a\\qb")')).toBe('root = Text("a\\qb")')
  })
})

describe('an escape that spells a character the program cannot type', () => {
  it('reads a \\u escape as the character it stands for', () => {
    expect(unescapeLangStrings('root = Text("caf\\u00e9")')).toBe('root = Text("café")')
    expect(unescapeLangStrings('root = Text("\\u2014")')).toBe('root = Text("—")')
  })

  it('keeps a character written as a surrogate pair whole', () => {
    expect(unescapeLangStrings('root = Text("\\uD83D\\uDE00")')).toBe('root = Text("😀")')
  })

  it('reads a \\x escape and a \\/ escape', () => {
    expect(unescapeLangStrings('root = Text("\\x41")')).toBe('root = Text("A")')
    expect(unescapeLangStrings('root = Text("a\\/b")')).toBe('root = Text("a/b")')
  })

  it('keeps an escape that is not a complete one as written', () => {
    // Three hex digits, no digits, or a truncated escape at the end of the program: the model's
    // text is not ours to guess at, and dropping the backslash loses what it wrote.
    expect(unescapeLangStrings('root = Text("\\u00e")')).toBe('root = Text("\\u00e")')
    expect(unescapeLangStrings('root = Text("\\xZZ")')).toBe('root = Text("\\xZZ")')
    expect(unescapeLangStrings('root = Text("\\u')).toBe('root = Text("\\u')
  })

  it('leaves an uppercase escape alone', () => {
    // `C:\Users` is a path, not an escape: only the lowercase forms a program writes are read.
    expect(unescapeLangStrings('root = Text("C:\\Users")')).toBe('root = Text("C:\\Users")')
  })
})

describe('a unicode or hex escape that stands for a quote or a backslash', () => {
  const parser = { keepQuoteEscapes: true }

  it('stays an escape when the text goes back to the parser', () => {
    // Decoded, `Text("a\u0022b")` became `Text("a"b")`: the string ended at the quote and the
    // program no longer parsed. `\u005C` is worse — it escapes whatever follows it.
    expect(unescapeLangStrings('root = Text("a\\u0022b")', parser)).toBe('root = Text("a\\u0022b")')
    expect(unescapeLangStrings('root = Text("a\\u005Cb")', parser)).toBe('root = Text("a\\u005Cb")')
    expect(unescapeLangStrings('root = Text("a\\u005cb")', parser)).toBe('root = Text("a\\u005cb")')
    expect(unescapeLangStrings('root = Text("a\\x22b")', parser)).toBe('root = Text("a\\x22b")')
    expect(unescapeLangStrings('root = Text("a\\x5Cb")', parser)).toBe('root = Text("a\\x5Cb")')
  })

  it('keeps every other escape decoded around it', () => {
    expect(unescapeLangStrings('root = Text("a\\u00e9b\\u0022c")', parser)).toBe('root = Text("aéb\\u0022c")')
  })

  it('decodes them for a caller that only displays the text', () => {
    expect(unescapeLangStrings('root = Text("a\\u0022b")')).toBe('root = Text("a"b")')
    expect(unescapeLangStrings('root = Text("a\\u005Cb")')).toBe('root = Text("a\\b")')
  })
})

describe('an escaped backslash that goes back to the parser', () => {
  it('stays escaped, so it cannot escape the character after it', () => {
    expect(unescapeLangStrings('root = Text("a\\\\b")', { keepQuoteEscapes: true })).toBe('root = Text("a\\\\b")')
    expect(unescapeLangStrings('root = Text("a\\\\nb")', { keepQuoteEscapes: true })).toBe('root = Text("a\\\\nb")')
  })

  it('is decoded for a caller that only displays the text', () => {
    expect(unescapeLangStrings('root = Text("a\\\\b")')).toBe('root = Text("a\\b")')
  })
})
