import { describe, expect, it } from 'vitest'

import { CARD_ROWS_MAX, CARD_TITLE_MAX, openUiCardFromAttrs, openUiLangForCard, openUiProgramFor } from './openui-chat'

/**
 * The program's shape and its fidelity to the card the model sent, written
 * before the generator: every kind gets a program, the rows keep their order and
 * their caps, an empty value stays different from a zero, a number keeps its
 * unit, and a card the module cannot draw says so instead of drawing something
 * else.
 */

/** The statements of a program, without the blank tail. */
const statements = (lang: string) => lang.trimEnd().split('\n')

/** Every statement whose name matches `name`. */
const statement = (lang: string, name: string) => statements(lang).find(line => line.startsWith(`${name} = `)) ?? ''

/** The string literals a statement carries, read back the way the parser reads them. */
const literals = (line: string) => [...line.matchAll(/"((?:[^"\\]|\\.)*)"/g)].map(match => JSON.parse(`"${match[1]}"`) as string)

const ATTRS: Record<string, Record<string, string>> = {
  wizard: { kind: 'wizard', steps: 'Satu|Dua|Tiga', title: 'Rilis' },
  choice: { kind: 'choice', options: 'Keluarga|Teman', title: 'Acara apa?' },
  status: { items: 'Hook:siap|Credential:gagal', kind: 'status', title: 'Gate' },
  table: { columns: 'Toko|Harga', kind: 'table', rows: 'A;1|B;2', title: 'Dua toko' },
  compare: { kind: 'compare', left: 'Harga: 1|Garansi: 1 tahun', pick: 'left', right: 'Harga: 2|Garansi: 2 tahun', title: 'Dua' },
  form: { fields: 'Nama|Nomor', kind: 'form', submit: 'Simpan', title: 'Data' },
  trace: { kind: 'trace', steps: 'Baca|Cari|Tulis', title: 'Cara' },
  flow: { details: 'Satu.|Dua.', kind: 'flow', nodes: 'Kumpul|Olah|Kirim', title: 'Alur' },
  chart: { kind: 'chart', labels: 'Senin|Selasa', source: 'Rekap', title: 'Pesanan', unit: 'pesanan', values: '12|0' },
  map: { kind: 'map', places: 'Kantor;1.2;110.3|Rumah;1.4;110.5', title: 'Titik' },
  interview: { g1_options: 'Keluarga|Teman', g2_options: 'Sehari|Dua hari', groups: 'Untuk siapa?|Berapa lama?', kind: 'interview', title: 'Rencana' },
  quiz: { kind: 'quiz', q1_answer: 'A', q1_explain: 'Ibu kotanya Surabaya.', q1_options: 'Surabaya|Malang', questions: 'Ibu kota Jawa Timur?', title: 'Kuis' }
}

describe('openui chat: every documented kind gets a program', () => {
  it('draws each of the twelve kinds', () => {
    for (const [kind, attrs] of Object.entries(ATTRS)) {
      const built = openUiProgramFor(attrs)

      expect(built, `${kind} has a program`).not.toBeNull()
      expect(built?.kind).toBe(kind)
      expect(statements(built?.lang ?? '')[0], `${kind} is rooted in a Card`).toMatch(/^root = Card\(\[/)
    }
  })

  it('roots the program in the library card and its own heading', () => {
    const lang = openUiProgramFor(ATTRS.status)?.lang ?? ''

    expect(statement(lang, 'head')).toBe('head = Col([Title("Gate", "md")], 1)')
  })

  it('gives a card with no title no heading at all', () => {
    const lang = openUiProgramFor({ items: 'Hook:siap', kind: 'status' })?.lang ?? ''

    expect(lang).not.toContain('Title(')
    expect(statements(lang)[0]).toBe('root = Card([rows], null, 3, 4)')
  })
})

describe('openui chat: the rows keep their order and their caps', () => {
  it('writes one row per step, in the order they were sent', () => {
    const lang = openUiProgramFor(ATTRS.wizard)?.lang ?? ''

    expect(literals(statement(lang, 'steps'))).toEqual(expect.arrayContaining(['Satu', 'Dua', 'Tiga']))
    expect(statement(lang, 'steps')).toContain('n: 1')
    expect(statement(lang, 'steps').indexOf('Satu')).toBeLessThan(statement(lang, 'steps').indexOf('Tiga'))
  })

  it('drops the rows past the cap instead of drawing a ninth step', () => {
    const nine = Array.from({ length: 9 }, (_, index) => `Langkah ${index + 1}`).join('|')
    const card = openUiCardFromAttrs('wizard', { steps: nine })

    expect(card?.kind === 'wizard' && card.steps).toHaveLength(CARD_ROWS_MAX)
  })

  it('keeps a table row short of cells rather than dropping it', () => {
    const lang = openUiProgramFor({ columns: 'A|B|C', kind: 'table', rows: 'satu|dua;2' })?.lang ?? ''

    expect(statement(lang, 'table')).toContain('["satu", "", ""]')
  })

  it('pairs a compare side row for row, and says which side is picked', () => {
    const lang = openUiProgramFor(ATTRS.compare)?.lang ?? ''

    expect(statement(lang, 'left')).toContain('Badge("Dipilih", "success")')
    expect(statement(lang, 'right')).not.toContain('Badge(')
    expect(literals(statement(lang, 'left'))).toEqual(expect.arrayContaining(['Harga: 1', 'Garansi: 1 tahun']))
  })
})

describe('openui chat: an empty value stays different from a zero', () => {
  it('keeps a zero bar and its label', () => {
    const lang = openUiProgramFor(ATTRS.chart)?.lang ?? ''

    expect(statement(lang, 'data')).toContain('Nilai: 0')
    expect(literals(statement(lang, 'data'))).toContain('Selasa')
  })

  it('refuses a chart whose labels and values disagree, instead of inventing a bar', () => {
    expect(openUiProgramFor({ kind: 'chart', labels: 'Senin|Selasa', values: '12' })).toBeNull()
    expect(openUiProgramFor({ kind: 'chart', labels: 'Senin', values: 'dua' })).toBeNull()
  })

  it('keeps a status row whose state word is missing, and says nothing about its state', () => {
    const lang = openUiProgramFor({ items: 'Hook', kind: 'status' })?.lang ?? ''

    expect(statement(lang, 'items')).toContain('state: ""')
  })
})

describe('openui chat: a number keeps its unit and its source', () => {
  it('names the unit in the data table and keeps the source as a caption', () => {
    const lang = openUiProgramFor(ATTRS.chart)?.lang ?? ''

    expect(literals(statement(lang, 'table'))).toContain('Nilai (pesanan)')
    expect(literals(statement(lang, 'table'))).toContain('12 pesanan')
    expect(statement(lang, 'source')).toBe('source = Caption("Sumber: Rekap")')
  })

  it('has no source line when the card names none', () => {
    const lang = openUiProgramFor({ kind: 'chart', labels: 'Senin', values: '1' })?.lang ?? ''

    expect(statement(lang, 'source')).toBe('source = null')
  })
})

describe('openui chat: a hostile label survives the program', () => {
  // `|` is the directive's own row separator, so it is not a label a card can carry.
  const hostile = ['He said "hi"', 'brace {x}', 'at @ToAssistant', 'back\\slash', 'line\nbreak']

  it('round-trips every label through its literal', () => {
    for (const label of hostile) {
      const lang = openUiProgramFor({ kind: 'choice', options: `${label}|Dua` })?.lang ?? ''
      const read = literals(statement(lang, 'choices'))

      expect(read, label).toContain(label)
    }
  })

  it('never lets a label end the statement it is written in', () => {
    for (const label of hostile) {
      const lang = openUiProgramFor({ kind: 'choice', options: `${label}|Dua` })?.lang ?? ''

      for (const line of statements(lang)) {
        expect((line.match(/"/g)?.length ?? 0) % 2, line).toBe(0)
      }
    }
  })
})

describe('openui chat: a card it cannot draw says so', () => {
  it('refuses an unknown kind', () => {
    expect(openUiProgramFor({ kind: 'nope', title: 'x' })).toBeNull()
  })

  it('refuses a choice with one option, a duplicate option, or no options', () => {
    expect(openUiProgramFor({ kind: 'choice', options: 'Satu' })).toBeNull()
    expect(openUiProgramFor({ kind: 'choice', options: 'Satu|Satu' })).toBeNull()
    expect(openUiProgramFor({ kind: 'choice' })).toBeNull()
  })

  it('refuses a map point without a finite coordinate', () => {
    expect(openUiProgramFor({ kind: 'map', places: 'Kantor;abc;110.3' })).toBeNull()
  })

  it('refuses an empty directive rather than drawing an empty card', () => {
    expect(openUiProgramFor({})).toBeNull()
  })

  it('draws the same card the baseline would refuse: a one-step wizard is prose', () => {
    expect(openUiCardFromAttrs('wizard', { steps: 'Hanya satu' })).toBeNull()
  })
})

describe('openui chat: the switch is not this module', () => {
  it('builds the program whether or not it will be drawn: the caller owns the switch', () => {
    expect(openUiLangForCard({ kind: 'trace', steps: ['Satu'], title: '' })).toContain('List(["Satu"], "number")')
  })
})

describe('openui chat: a table says what it cannot draw', () => {
  it('reads cells that use the row separator as a grid, not one value per line', () => {
    const lang =
      openUiProgramFor({
        columns: 'Toko|Harga (Rp)|Stok (unit)',
        kind: 'table',
        rows: 'Plaza IT|8.450.000|12|Era Blue|8.900.000|3',
        title: 'Stok'
      })?.lang ?? ''

    expect(statement(lang, 'table')).toBe(
      'table = Table(["Toko", "Harga (Rp)", "Stok (unit)"], [["Plaza IT", "8.450.000", "12"], ["Era Blue", "8.900.000", "3"]])'
    )
  })

  it('names the columns past the card width instead of dropping them in silence', () => {
    const lang = openUiProgramFor({ columns: 'A|B|C|D|E|F', kind: 'table', rows: '1;2;3;4;5;6', title: 'Enam' })?.lang ?? ''

    expect(literals(statement(lang, 'table'))).toEqual(['A', 'B', 'C', 'D', 'E', '1', '2', '3', '4', '5'])
    expect(statement(lang, 'note')).toBe('note = Caption("Kolom lain tidak ditampilkan: F")')
  })

  it('draws no caption when every column fits', () => {
    const lang = openUiProgramFor(ATTRS.table)?.lang ?? ''

    expect(statement(lang, 'note')).toBe('note = null')
    expect(literals(statement(lang, 'table'))).toEqual(['Toko', 'Harga', 'A', '1', 'B', '2'])
  })
})

/** n rows joined by the directive's separator, numbered from 1 so a row is easy to point at. */
const rows = (count: number, make: (index: number) => string) =>
  Array.from({ length: count }, (_, index) => make(index + 1)).join('|')
const nine = (make: (index: number) => string) => rows(9, make)
const seven = (make: (index: number) => string) => rows(7, make)
const six = (make: (index: number) => string) => rows(6, make)

describe('openui chat: a card says what it left out', () => {
  /**
   * One row past the cap, per kind. The cap itself stays (the library card has a height); what the
   * card may not do is read as the whole answer when the model sent more.
   */
  const OVERFLOWING: Record<string, { attrs: Record<string, string>; dropped: number }> = {
    wizard: { attrs: { kind: 'wizard', steps: nine(i => `Langkah ${i}`), title: 'Rilis' }, dropped: 1 },
    choice: { attrs: { kind: 'choice', options: seven(i => `Pilihan ${i}`), title: 'Acara apa?' }, dropped: 1 },
    status: { attrs: { items: nine(i => `Baris ${i}:siap`), kind: 'status', title: 'Gate' }, dropped: 1 },
    table: {
      attrs: { columns: 'Toko|Harga', kind: 'table', rows: nine(i => `Toko ${i};${i}`), title: 'Toko dan harga' },
      dropped: 1
    },
    compare: {
      attrs: {
        kind: 'compare',
        left: seven(i => `Baris ${i}: kiri`),
        right: seven(i => `Baris ${i}: kanan`),
        title: 'Dua sisi'
      },
      dropped: 2
    },
    form: { attrs: { fields: seven(i => `Isian ${i}`), kind: 'form', title: 'Data' }, dropped: 1 },
    trace: { attrs: { kind: 'trace', steps: nine(i => `Bukti ${i}`), title: 'Cara' }, dropped: 1 },
    flow: {
      attrs: { details: seven(i => `Detail ${i}`), kind: 'flow', nodes: seven(i => `Tahap ${i}`), title: 'Alur' },
      dropped: 1
    },
    chart: {
      attrs: { kind: 'chart', labels: seven(i => `Hari ${i}`), title: 'Pesanan', values: seven(i => String(i)) },
      dropped: 1
    },
    map: { attrs: { kind: 'map', places: six(i => `Titik ${i};1.${i};110.${i}`), title: 'Peta' }, dropped: 1 },
    interview: {
      attrs: {
        g1_options: 'Satu|Dua',
        g2_options: 'Satu|Dua',
        g3_options: 'Satu|Dua',
        g4_options: 'Satu|Dua',
        g5_options: 'Satu|Dua',
        groups: 'a|b|c|d|e',
        kind: 'interview',
        title: 'Rencana'
      },
      dropped: 1
    },
    quiz: {
      attrs: {
        kind: 'quiz',
        q1_answer: 'A',
        q1_options: 'Satu|Dua',
        q2_answer: 'A',
        q2_options: 'Satu|Dua',
        q3_answer: 'A',
        q3_options: 'Satu|Dua',
        q4_answer: 'A',
        q4_options: 'Satu|Dua',
        q5_answer: 'A',
        q5_options: 'Satu|Dua',
        q6_answer: 'A',
        q6_options: 'Satu|Dua',
        questions: 'a|b|c|d|e|f',
        title: 'Kuis'
      },
      dropped: 1
    }
  }

  for (const [kind, { attrs, dropped }] of Object.entries(OVERFLOWING)) {
    it(`${kind}: names the rows the card could not show`, () => {
      const lang = openUiProgramFor(attrs)?.lang ?? ''

      expect(lang, `${kind} still draws`).not.toBe('')
      expect(literals(lang)).toContain(`${dropped} lainnya tidak ditampilkan`)
      // The caption is only worth writing if the card it belongs to points at it: a card whose root
      // never lists ``more`` reads as the whole answer while the dropped rows are unreachable.
      expect(statement(lang, 'root'), `${kind} puts the caption in its card`).toContain('more')
    })
  }

  it('says nothing about rows it did not drop', () => {
    const lang = openUiProgramFor(ATTRS.wizard)?.lang ?? ''

    expect(lang).not.toContain('lainnya tidak ditampilkan')
  })

  it('names the columns it cannot draw, in a caption', () => {
    const lang = openUiProgramFor({ columns: 'A|B|C|D|E|F', kind: 'table', rows: '1;2;3;4;5;6' })?.lang ?? ''

    expect(literals(statement(lang, 'note'))).toEqual(['Kolom lain tidak ditampilkan: F'])
  })
})

describe('openui chat: a title it had to shorten is marked', () => {
  it('keeps a title that fits, exactly as sent', () => {
    const lang = openUiProgramFor({ items: 'Hook:siap', kind: 'status', title: 'Gate' })?.lang ?? ''

    expect(statement(lang, 'head')).toContain('Title("Gate", "md")')
  })

  it('does not shorten a title the baseline would show in full', () => {
    // The baseline reads a title up to 200 characters; a shorter cap here would cut words the
    // reader's own card keeps, and nothing about the library card needs that.
    const title = 'x'.repeat(CARD_TITLE_MAX)
    const lang = openUiProgramFor({ items: 'Hook:siap', kind: 'status', title })?.lang ?? ''

    expect(CARD_TITLE_MAX).toBe(200)
    expect(literals(statement(lang, 'head'))).toContain(title)
  })

  it('marks a title it had to shorten instead of cutting it quietly', () => {
    const title = 'y'.repeat(CARD_TITLE_MAX + 60)
    const lang = openUiProgramFor({ items: 'Hook:siap', kind: 'status', title })?.lang ?? ''
    const shown = literals(statement(lang, 'head'))[0] ?? ''

    expect(shown.endsWith('\u2026')).toBe(true)
    expect(shown).toHaveLength(CARD_TITLE_MAX)
  })
})
