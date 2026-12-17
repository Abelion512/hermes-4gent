import { describe, expect, it } from 'vitest'

import { OPENUI_CHOICE_MAX, type OpenUiChoice, openUiChoiceFromAttrs, openUiLangForChoice } from './openui-lang'

/**
 * The program's shape, written before the generator: one `OptionCard` per
 * option, in the order the model sent them, and every label a single string
 * literal the OpenUI parser reads back unchanged.
 */
const statements = (lang: string) => lang.trimEnd().split('\n')
const optionLines = (lang: string) => statements(lang).filter(line => /= OptionCard\(/.test(line))
/** The first string literal of a statement, read back the way the parser reads it. */
const firstLiteral = (line: string) => JSON.parse(/\(("(?:[^"\\]|\\.)*")/.exec(line)![1]) as string

const choice = (attrs: Record<string, string>): OpenUiChoice => {
  const parsed = openUiChoiceFromAttrs(attrs)

  if (!parsed) {
    throw new Error(`not a choice: ${JSON.stringify(attrs)}`)
  }

  return parsed
}

const program = (attrs: Record<string, string>) => openUiLangForChoice(choice(attrs))

describe('openui lang: one OptionCard per option', () => {
  it('draws one card per option, in the order they were sent', () => {
    const lang = program({ title: 'Pilih', options: 'Satu|Dua|Tiga' })

    expect(optionLines(lang)).toHaveLength(3)
    expect(optionLines(lang).map(firstLiteral)).toEqual(['Satu', 'Dua', 'Tiga'])
  })

  it('roots the program in the chat library card and names the field', () => {
    const lang = program({ options: 'Satu|Dua' })

    expect(statements(lang)[0]).toBe('root = Card([cards])')
    expect(statements(lang)).toContain('cards = OptionCards("choice", "single", [o1, o2])')
  })

  it('takes the title as the header, and no header when the card has none', () => {
    expect(program({ title: 'Mau kopi apa?', options: 'Satu|Dua' })).toContain('header = CardHeader("Mau kopi apa?")')
    expect(statements(program({ title: 'Mau kopi apa?', options: 'Satu|Dua' }))[0]).toBe('root = Card([header, cards])')
    expect(program({ options: 'Satu|Dua' })).not.toContain('CardHeader')
  })

  it('is a multiple-choice group only when the card says so', () => {
    expect(program({ options: 'Satu|Dua', multiple: 'true' })).toContain('OptionCards("choice", "multiple", [o1, o2])')
    expect(program({ options: 'Satu|Dua', multiple: 'false' })).toContain('OptionCards("choice", "single", [o1, o2])')
  })
})

describe('openui lang: a label keeps the characters it was given', () => {
  const hostile = [
    'He said "hi"',
    'back\\slash',
    'line\nbreak',
    'brace {x}',
    'at @ToAssistant',
    'pipe | inside',
    'emoji 🚀 ok',
    "quote'single",
    'tab\there',
    'two\r\nlines'
  ]

  // Built from the choice data, not from the attribute string: the pipe is the
  // attribute separator, so a label with a pipe in it never reaches here that way.
  for (const label of hostile) {
    it(`reads ${JSON.stringify(label)} back as itself, and as one statement`, () => {
      const lang = openUiLangForChoice({ title: '', options: [label, 'Dua'], multiple: false })

      expect(optionLines(lang)).toHaveLength(2)
      expect(firstLiteral(optionLines(lang)[0])).toBe(label)
      // The label's own newline must not become a statement of its own.
      expect(statements(lang)).toHaveLength(4)
    })
  }

  it('escapes the line separators JSON leaves raw', () => {
    const lang = openUiLangForChoice({ title: '', options: ['a\u2028b', 'Dua'], multiple: false })

    expect(statements(lang)).toHaveLength(4)
    expect(firstLiteral(optionLines(lang)[0])).toBe('a\u2028b')
  })

  it('splits a pipe in the attribute into two options, because the pipe is the separator', () => {
    expect(choice({ options: 'pipe | inside|Dua' }).options).toEqual(['pipe', 'inside', 'Dua'])
  })
})

describe('openui lang: what is not a choice', () => {
  it('drops a blank entry instead of drawing an empty card', () => {
    const parsed = openUiChoiceFromAttrs({ options: ' Satu | | Dua ' })

    expect(parsed?.options).toEqual(['Satu', 'Dua'])
  })

  it('refuses fewer than two options', () => {
    expect(openUiChoiceFromAttrs({ options: 'Satu' })).toBeNull()
    expect(openUiChoiceFromAttrs({ options: ' | ' })).toBeNull()
    expect(openUiChoiceFromAttrs({})).toBeNull()
  })

  it(`refuses more than ${OPENUI_CHOICE_MAX} options`, () => {
    const seven = Array.from({ length: OPENUI_CHOICE_MAX + 1 }, (_, index) => `P${index + 1}`).join('|')

    expect(openUiChoiceFromAttrs({ options: seven })).toBeNull()
  })

  it('refuses the same label twice', () => {
    expect(openUiChoiceFromAttrs({ options: 'Satu|Satu' })).toBeNull()
  })
})
