import { describe, expect, it } from 'vitest'

import { segmentTranscriptDirectives } from '@/lib/transcript-directives'

import { intelligentUiLangForChoice } from './intelligent-ui-surface'
import { openUiCardFromAttrs, openUiProgramFor } from './openui-chat'

/**
 * What the `::ui` reader does with the data itself, hostile or merely odd:
 * labels that carry characters the parser treats specially, numbers written the
 * way people write them, fields the model forgot, and attributes a hostile
 * payload repeated until something gives.
 *
 * Every case here asserts the program the card compiles to, not a drawing, so
 * the rules survive a renderer swap. A card that cannot be drawn faithfully
 * returns null and the caller shows the directive's own words.
 */

/** The statements of a program, without the blank tail. */
const statements = (lang: string) => lang.trimEnd().split('\n')

/** The string literals a statement carries, read back the way the parser reads them. */
const literals = (lang: string) =>
  [...lang.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(match => JSON.parse(`"${match[1]}"`) as string)

/** The attributes a directive's text carries, as the transcript parser reads them. */
const attrsOf = (text: string): Record<string, string> => {
  const parsed = segmentTranscriptDirectives(text)

  return parsed?.find(segment => segment.kind === 'directive')?.directive.attrs ?? {}
}

const langOf = (attrs: Record<string, string>): string => openUiProgramFor(attrs)?.lang ?? ''

describe('::ui attributes / words that are not plain ASCII', () => {
  it('[E6] emoji in the title and the options survive into the program', () => {
    const lang = langOf({ kind: 'choice', options: 'Espresso ☕|Latte 🥛', title: 'Mau kopi apa? ☀️' })

    expect(literals(lang)).toEqual(expect.arrayContaining(['Espresso ☕', 'Latte 🥛', 'Mau kopi apa? ☀️']))
  })

  it('[E7] right-to-left labels keep their order and their characters', () => {
    const lang = langOf({ kind: 'choice', options: 'قهوة|شاي', title: 'ماذا تشرب؟' })
    const labels = literals(lang).filter(value => value === 'قهوة' || value === 'شاي')

    expect(labels).toEqual(['قهوة', 'شاي'])
  })

  it('[E11] a control character in a label is escaped, not emitted raw', () => {
    const lang = langOf({ kind: 'choice', options: `a\u0007b|Dua`, title: 'Kartu' })

    expect(lang).toContain('\\u0007')
    expect(lang).not.toContain('\u0007')
  })

  it('[E12] a 5,000-character label with no spaces is carried as it is', () => {
    const label = 'x'.repeat(5_000)
    const card = openUiCardFromAttrs('choice', { options: `${label}|Dua` })

    expect(card?.kind === 'choice' && card.options[0]).toHaveLength(5_000)
  })

  it('[E13] a unicode line separator in a label cannot end the statement', () => {
    const lang = langOf({ kind: 'choice', options: `Satu\u2028Dua|Tiga`, title: 'Kartu' })
    const plain = langOf({ kind: 'choice', options: 'SatuDua|Tiga', title: 'Kartu' })

    // The separator is inside a quoted literal, so the program keeps its line
    // count: nothing after it can be read as a statement of its own.
    expect(statements(lang)).toHaveLength(statements(plain).length)
    expect(literals(lang).some(value => value.includes('\u2028'))).toBe(true)
  })

  it('[K8] a label carrying every special character survives the program intact', () => {
    const hostile = 'He said "hi" \\ {x} @ToAssistant $var = 1'
    const lang = langOf({ kind: 'choice', options: `${hostile}|Dua`, title: 'Kartu' })

    expect(literals(lang)).toContain(hostile)
    for (const line of statements(lang)) {
      expect((line.match(/"/g)?.length ?? 0) % 2, line).toBe(0)
    }
  })

  it('[K25] a 3,000-character label is carried whole: only the title is capped', () => {
    const label = 'y'.repeat(3_000)
    const lang = langOf({ kind: 'choice', options: `${label}|Dua`, title: 'Kartu' })

    expect(literals(lang)).toContain(label)
  })
})

describe('::ui attributes / missing and sloppy fields', () => {
  it('[E14] a title that is only spaces is treated as no title', () => {
    const lang = langOf({ items: 'Hook:siap', kind: 'status', title: '   ' })

    expect(lang).not.toContain('Title(')
  })

  it('[E15] options separated by newlines and extra pipes still read as two options', () => {
    const card = openUiCardFromAttrs('choice', { options: 'Satu|\n||Dua' })

    expect(card?.kind === 'choice' && card.options).toEqual(['Satu', 'Dua'])
  })

  it('[K19] an interview question with no options is not drawn as a form', () => {
    expect(openUiProgramFor({ groups: 'Untuk siapa?|Berapa lama?', kind: 'interview' })).toBeNull()
  })

  it('[K21] a form with no fields is not a form', () => {
    expect(openUiProgramFor({ kind: 'form', title: 'Data' })).toBeNull()
  })

  it('[K22] a form with one field and no submit label says Kirim', () => {
    const lang = langOf({ fields: 'Nama', kind: 'form', title: 'Data' })

    expect(lang).toContain('Button("Kirim"')
  })

  it('[K11] multiple="true" reaches the ::ui choice program and is ignored by the ::openui one', () => {
    // Two readers, one field: `::ui` draws a toggling choice, the
    // `::openui`/`::intelligentui` card is built from title and options only, so
    // the field is read there and then dropped on the floor.
    const multi = langOf({ kind: 'choice', multiple: 'true', options: 'Satu|Dua', title: 'Pilih' })

    expect(multi).toContain('@Toggle')
    expect(intelligentUiLangForChoice({ options: ['Satu', 'Dua'], title: 'Pilih' })).not.toContain('@Toggle')
  })

  it('[P14] an upper-case kind is not silently repaired into a card', () => {
    expect(openUiProgramFor({ columns: 'A|B', kind: 'Table', rows: '1;2' })).toBeNull()
  })
})

describe('::ui attributes / numbers written the way people write them', () => {
  it('[P10] numbers sent as strings are read as numbers', () => {
    const lang = langOf({ kind: 'chart', labels: 'Senin', values: '12', title: 'Pesanan' })

    expect(lang).toContain('Nilai: 12')
  })

  it('[P11] a decimal comma is a decimal, not two values', () => {
    const lang = langOf({ kind: 'chart', labels: 'Senin', values: '1,5', title: 'Rasio' })

    expect(lang).toContain('Nilai: 1.5')
  })

  it('[P12] a thousand separator is a thousand', () => {
    const lang = langOf({ kind: 'chart', labels: 'Senin', values: '8.450.000', title: 'Omzet' })

    expect(lang).toContain('Nilai: 8450000')
  })

  it('[P13] a value that is not a number at all is dropped, and the chart with it', () => {
    expect(openUiProgramFor({ kind: 'chart', labels: 'Senin', values: 'dua', title: 'Omzet' })).toBeNull()
  })
})

describe('::ui attributes / maps and quizzes with a broken field', () => {
  it('[K17] a map point with a broken coordinate is dropped, and the rest drawn', () => {
    const lang = langOf({ kind: 'map', places: 'Kantor;abc;110.3|Rumah;1.4;110.5', title: 'Titik' })

    expect(lang).toContain('"Rumah"')
    expect(lang).not.toContain('"Kantor"')
    expect(literals(lang)).toContain('1 lainnya tidak ditampilkan')
  })

  it('[K18] an empty coordinate is read as 0, so a broken point lands at (0,0)', () => {
    // A known wart, pinned on purpose: `Number('')` is 0, not a missing value.
    const lang = langOf({ kind: 'map', places: 'Kantor;;110.3', title: 'Titik' })

    expect(lang).toContain('MapMarker("Kantor", 0, 110.3, null)')
  })

  it('[K20] a quiz answer letter outside the options keeps the card and drops the verdict', () => {
    const lang = langOf({
      kind: 'quiz',
      q1_answer: 'E',
      q1_options: 'Surabaya|Malang',
      questions: 'Ibu kota Jawa Timur?',
      title: 'Kuis'
    })

    expect(lang).toContain('RadioGroup')
    expect(lang).toContain('r0 = null')
    expect(lang).not.toContain('Benar')
  })
})

describe('::ui attributes / what the parser hands over', () => {
  it('[P16] an attribute written in capitals is still that attribute', () => {
    const attrs = attrsOf('::ui{Kind="table" Columns="A|B" Rows="1;2"}')

    expect(attrs).toEqual({ columns: 'A|B', kind: 'table', rows: '1;2' })
    expect(openUiProgramFor(attrs)?.kind).toBe('table')
  })

  it('[P17] a duplicated attribute keeps the last value, and the card follows it', () => {
    const attrs = attrsOf('::ui{title="Pertama" title="Kedua" items="Hook:siap" kind="status"}')
    const lang = langOf(attrs)

    expect(attrs.title).toBe('Kedua')
    expect(literals(lang)).toContain('Kedua')
    expect(literals(lang)).not.toContain('Pertama')
  })

  it('[P18] an attribute name past 64 characters is read as its last 64', () => {
    // Not ignored and not kept whole: the name regex matches at any position, so
    // a long name arrives as its own tail and can never be the name it was.
    const long = 'a'.repeat(70)
    const attrs = attrsOf(`::ui{${long}="x" title="T" items="Hook:siap" kind="status"}`)

    expect(attrs[long]).toBeUndefined()
    expect(attrs['a'.repeat(64)]).toBe('x')
    expect(attrs.title).toBe('T')
  })

  it('[P25] a payload with every attribute repeated 50 times does not throw', () => {
    const body = `kind="table" ${'columns="A|B" rows="1;2" '.repeat(50)}`
    const attrs = attrsOf(`::ui{${body}}`)

    expect(attrs.kind).toBe('table')
    expect(() => openUiProgramFor(attrs)).not.toThrow()
    expect(openUiProgramFor(attrs)?.kind).toBe('table')
  })
})

describe('::ui attributes / the table shapes that carry the most', () => {
  it('[E17] a ::ui card with 8 rows and 5 columns is drawn whole', () => {
    const columns = 'A|B|C|D|E'
    const rows = Array.from({ length: 8 }, (_, index) => `${index};${index};${index};${index};${index}`).join('|')
    const lang = langOf({ columns, kind: 'table', rows, title: 'Penuh' })

    expect(literals(lang)).not.toContain('lainnya tidak ditampilkan')
    expect(literals(lang)).toEqual(expect.arrayContaining(['A', 'E']))
    expect(literals(lang)).toContain('7')
  })
})
