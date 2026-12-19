import { readFile } from 'node:fs/promises'

import { describe, expect, it } from 'vitest'

import { CARD_KINDS, CARD_ROWS_MAX, openUiCardFromAttrs, openUiLangForCard, openUiProgramFor } from './programs'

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
  compare: { kind: 'compare', left: 'Harga: 1|Garansi: 1 tahun', leftTitle: 'Toko A', pick: 'left', right: 'Harga: 2|Garansi: 2 tahun', rightTitle: 'Toko B', title: 'Dua' },
  form: { fields: 'Nama|Nomor', kind: 'form', submit: 'Simpan', title: 'Data' },
  trace: { kind: 'trace', steps: 'Baca|Cari|Tulis', title: 'Cara' },
  flow: { details: 'Satu.|Dua.', kind: 'flow', nodes: 'Kumpul|Olah|Kirim', title: 'Alur' },
  chart: { kind: 'chart', labels: 'Senin|Selasa', source: 'Rekap', title: 'Pesanan', unit: 'pesanan', values: '12|0' },
  interview: { g1_options: 'Keluarga|Teman', g2_options: 'Sehari|Dua hari', groups: 'Untuk siapa?|Berapa lama?', kind: 'interview', title: 'Rencana' },
  quiz: { kind: 'quiz', q1_answer: 'A', q1_explain: 'Ibu kotanya Surabaya.', q1_options: 'Surabaya|Malang', questions: 'Ibu kota Jawa Timur?', title: 'Kuis' }
}

describe('openui chat: every documented kind gets a program', () => {
  it('draws each of the eleven kinds the grammar documents', () => {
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

  it('drops a row label whose value already says what it is', () => {
    const lang =
      openUiProgramFor({
        kind: 'compare',
        left: 'Harga: Rp8.450.000|RAM: 16GB|Garansi: 2 tahun|Skor: 87|Kirim dari Surabaya: 2 hari',
        right: 'Harga: Rp8.900.000|RAM: 8GB|Garansi: 1 tahun|Skor: 90',
        pick: 'left',
        title: 'Dua laptop'
      })?.lang ?? ''

    const left = literals(statement(lang, 'left'))

    // The owner's rule: no label in front of a value that carries its own unit.
    expect(left).toContain('Rp8.450.000')
    expect(left).toContain('16GB')
    expect(left).toContain('2 tahun')
    // A bare number keeps its label: "87" alone says nothing.
    expect(left).toContain('Skor: 87')
    expect(left.some(text => /^(Harga|RAM|Garansi):/.test(text))).toBe(false)
    // A label that carries a condition stays: the value alone would lose where it ships from.
    expect(left).toContain('Kirim dari Surabaya: 2 hari')
  })

  it('names each compare side from the model own title, never from a row or a position', () => {
    const named = openUiProgramFor(ATTRS.compare)?.lang ?? ''

    expect(literals(statement(named, 'left'))).toContain('Toko A')
    expect(literals(statement(named, 'right'))).toContain('Toko B')
    expect(named).not.toMatch(/\bKiri\b|\bKanan\b/)

    // A side the model did not name gets no heading at all: a guess would read as a name.
    const unnamed =
      openUiProgramFor({ kind: 'compare', left: 'Harga: 1', pick: '', right: 'Harga: 2', title: 'Dua' })?.lang ?? ''

    expect(statement(unnamed, 'left')).not.toContain('Title(')
    expect(statement(unnamed, 'right')).not.toContain('Title(')
  })

  it('pairs a compare side row for row, and says which side is picked', () => {
    const lang = openUiProgramFor(ATTRS.compare)?.lang ?? ''

    expect(statement(lang, 'left')).toContain('Badge("Dipilih", "success")')
    expect(statement(lang, 'right')).not.toContain('Badge(')
    expect(literals(statement(lang, 'left'))).toEqual(expect.arrayContaining(['Harga: 1', '1 tahun']))
  })
})

describe('openui chat: a table says what it cannot draw', () => {
  it('names the columns past the card width instead of dropping them in silence', () => {
    const lang =
      openUiProgramFor({
        columns: 'Siklus|ATH|Bottom|Turun (%)|Naik (%)|Catatan',
        kind: 'table',
        rows: '2017|19666|3215|-84|2100|puncak Desember',
        title: 'Siklus BTC'
      })?.lang ?? ''

    // Five columns drawn, the sixth named in a caption — and the kept cells stay in their columns.
    expect(literals(statement(lang, 'table'))).toContain('Naik (%)')
    expect(literals(statement(lang, 'table'))).not.toContain('Catatan')
    expect(statement(lang, 'note')).toContain('Catatan')
    expect(literals(statement(lang, 'table'))).toContain('-84')
  })

  it('draws no caption when every column fits', () => {
    const lang = openUiProgramFor(ATTRS.table)?.lang ?? ''

    expect(statement(lang, 'note')).toBe('note = null')
  })

  it('reads a row whose cells are separated by the row separator as cells', () => {
    const lang =
      openUiProgramFor({
        columns: 'Toko|Harga|Stok',
        kind: 'table',
        rows: 'Plaza IT|8.450.000|12|Era Blue|8.900.000|3',
        title: 'Stok'
      })?.lang ?? ''

    // One row, three cells: '|' inside a row is a cell separator, not a new row.
    expect(literals(statement(lang, 'table'))).toEqual(
      expect.arrayContaining(['Toko', 'Harga', 'Stok', 'Plaza IT', '8.450.000', '12'])
    )
  })
})

describe('openui chat: a chart can carry a second series', () => {
  it('draws both series on the same labels, and names them', () => {
    const lang =
      openUiProgramFor({
        kind: 'chart',
        labels: '2013|2017|2021',
        series2: 'Bottom',
        title: 'BTC tiap siklus',
        unit: 'USD',
        values: '1163|19666|69000',
        values2: '152|3215|15476'
      })?.lang ?? ''

    expect(statement(lang, 'chart')).toContain('["Nilai", "Bottom"]')
    expect(literals(statement(lang, 'table'))).toContain('Bottom (USD)')
    expect(literals(statement(lang, 'table'))).toContain('15476 USD')
  })

  it('drops a second series that does not line up with the labels', () => {
    const lang =
      openUiProgramFor({
        kind: 'chart',
        labels: '2013|2017',
        series2: 'Bottom',
        title: 'BTC',
        values: '1163|19666',
        values2: '152'
      })?.lang ?? ''

    expect(statement(lang, 'chart')).not.toContain('Bottom')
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

  it('leaves a map directive without a program, so its own text is drawn', () => {
    // The pinned library has no Map component, so the grammar no longer names the
    // kind; an older directive still falls back to the paragraph's text.
    expect(openUiProgramFor({ kind: 'map', places: 'Kantor;1.2;110.3', title: 'Titik' })).toBeNull()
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

describe('openui chat: the grammar names exactly the kinds this module draws', () => {
  it('keeps agent/openui-cards.json and CARD_KINDS the same list', async () => {
    // The prompt the model reads is generated from that catalog, so a kind the
    // renderer cannot draw would be a promise the chat breaks: `map` was one,
    // because the pinned library ships no Map component.
    const catalog = JSON.parse(
      await readFile(new URL('../../../../../agent/openui-cards.json', import.meta.url), 'utf8')
    ) as { kinds: Array<{ kind: string }> }

    expect(catalog.kinds.map(card => card.kind).sort()).toEqual([...CARD_KINDS].sort())
  })
})
