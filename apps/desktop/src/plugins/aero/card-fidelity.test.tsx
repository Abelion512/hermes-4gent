// @vitest-environment jsdom
/**
 * The standing standard for the Aero card catalogue, one suite for all twelve kinds.
 *
 * Two questions per kind, and the second one is the one that matters: does the card have the shape
 * it claims (a heading, the widget surface, content rows), and does it carry the content it was
 * given without changing it? The fidelity half is the six rules the owner set on 16 Dec:
 *
 *  1. a shortened piece is visible as shortened, never silently dropped;
 *  2. empty is distinguishable from zero;
 *  3. the order the answer sent is the order the card shows;
 *  4. a number keeps its unit;
 *  5. odd characters are safe: markup stays text, no broken layout, no mojibake;
 *  6. no invented field: a card never renders something the data did not contain.
 *
 * The per-kind suites (wizard-card.test.tsx, chart-card.test.tsx, ...) own the look of each card.
 * This suite owns the contract every card shares, so a kind that drifts is caught once, here.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import aero from './aero-baseline.mjs'

vi.mock('@hermes/plugin-sdk', () => ({
  TRANSCRIPT_DIRECTIVE_AREA: 'transcript.directives',
  haptic: () => undefined,
  host: { composer: { submit: () => true } }
}))

type Directive = { attrs: Record<string, string>; source: string; streaming: boolean; sessionId: string }
let renderDirective: ((props: Directive) => unknown) | undefined

type RegisterArg = Parameters<typeof aero.register>[0]
aero.register({
  storage: { get: () => null, set: () => {} },
  register: (contribution: { data: { name: string; render: (props: Directive) => unknown } }) => {
    if (contribution.data.name === 'ui') {
      renderDirective = contribution.data.render
    }
  }
} as unknown as RegisterArg)

/** Each card gets its own session, so one card's send can never be read as another's. */
let session = 0
const card = (attrs: Record<string, string>) =>
  render(<>{renderDirective!({ attrs, source: '', streaming: false, sessionId: `owner-fidelity-${++session}` })}</>)

const textOf = (root: Element | null) => (root?.textContent ?? '').replace(/\s+/g, ' ')
const styleOf = (element: Element | null) => (element?.getAttribute('style') ?? '').replace(/\s+/g, ' ')
const root = (container: HTMLElement) => container.querySelector('[data-aero-kind]')
const rowTexts = (container: HTMLElement, hook: string) =>
  [...container.querySelectorAll(`[data-aero-row="${hook}"]`)].map(row =>
    [...row.children].map(cell => (cell.textContent ?? '').trim()).filter(Boolean).join(' ') || (row.textContent ?? '').trim()
  )

/** Markup, quotes and an emoji, all of which must reach the card as text and only as text. */
const ODD = '<b>tebal</b> & "kutip" \u201cnyamuk\u201d \ud83d\ude00'

const LONG = (n: number) => 'k'.repeat(n)

type Kind = {
  kind: string
  /** A minimal, valid card: enough rows to be a card at all. */
  attrs: Record<string, string>
  /** The hook its content rows carry, when the card draws rows the reader can see. */
  hook?: string
  /** The row texts the fixture must produce, in order. */
  rows?: string[]
  /** A kind whose rows are inputs and whose words live in a label beside them. */
  labelHook?: string
  /** The same card with one piece that has to be shortened, and the attr that carries it. */
  long: Record<string, string>
  /** The same card with one row that carries odd characters, and the text that must survive. */
  odd: Record<string, string>
  /** A row past the documented cap, when the kind keeps the card and drops the extra. */
  overflow?: Record<string, string>
  /** The number of rows that survive the cap, when overflow is defined. */
  kept?: number
  /** The number the card has to print as left out, when overflow is defined. */
  dropped?: number
  /**
   * A kind that refuses the card rather than cut this piece. An option the reader picks, or the name
   * of a place, is read whole or not at all: a cut label would ask someone to choose words they cannot
   * finish reading, and a cut place name points at a different place.
   */
  refusesLong?: true
}

const KINDS: Kind[] = [
  {
    kind: 'wizard',
    attrs: { kind: 'wizard', title: 'Siapkan rilis', steps: 'Jalankan unit test|Perbaiki typecheck|Minta review' },
    long: { steps: `${LONG(220)}|Perbaiki typecheck` },
    odd: { steps: `${ODD}|Perbaiki typecheck` },
    overflow: { steps: Array.from({ length: 9 }, (_, i) => `Langkah ${i + 1}`).join('|') },
    kept: 8,
    dropped: 1
  },
  {
    kind: 'choice',
    attrs: { kind: 'choice', title: 'Makan malam ini buat acara apa?', options: 'Keluarga|Nongkrong bareng temen|Date' },
    hook: 'choice',
    rows: ['Keluarga', 'Nongkrong bareng temen', 'Date'],
    long: { options: `${LONG(2010)}|Nongkrong bareng temen` },
    odd: { options: `${ODD}|Nongkrong bareng temen` }
  },
  {
    kind: 'status',
    attrs: { kind: 'status', title: 'Cek situs sebelum rilis', items: 'Halaman depan:siap|Form kontak:gagal|Pembayaran:belum dicek' },
    hook: 'status',
    rows: ['Form kontak gagal', 'Pembayaran belum dicek'],
    long: { items: `${LONG(220)}:siap|Form kontak:gagal` },
    odd: { items: `${ODD}:gagal|Form kontak:siap` },
    overflow: { items: Array.from({ length: 9 }, (_, i) => `Baris ${i + 1}:siap`).join('|') },
    kept: 8,
    dropped: 1
  },
  {
    kind: 'table',
    attrs: { kind: 'table', title: 'Toko dan harga', columns: 'Toko|Harga (Rp)', rows: 'Plaza IT;8.450.000|Era Blue;8.900.000|Tokopedia;8.299.000' },
    hook: 'table',
    rows: ['Plaza IT Rp8.450.000', 'Era Blue Rp8.900.000', 'Tokopedia termurah Rp8.299.000'],
    long: { rows: `${LONG(220)};8.450.000|Era Blue;8.900.000` },
    odd: { rows: `${ODD};8.450.000|Era Blue;8.900.000` },
    overflow: { rows: Array.from({ length: 9 }, (_, i) => `Toko ${i + 1};${i}00`).join('|') },
    kept: 8,
    dropped: 1
  },
  {
    kind: 'compare',
    attrs: { kind: 'compare', title: 'Bandingkan dua toko', left: 'Harga: Rp8.299.000|Garansi: 1 tahun', right: 'Harga: Rp8.450.000|Garansi: 2 tahun' },
    hook: 'compare',
    long: { left: `${LONG(220)}: Rp8.299.000|Garansi: 1 tahun` },
    odd: { left: `Harga: ${ODD}|Garansi: 1 tahun` },
    overflow: {
      left: Array.from({ length: 7 }, (_, i) => `Baris ${i + 1}: kiri ${i + 1}`).join('|'),
      right: Array.from({ length: 7 }, (_, i) => `Baris ${i + 1}: kanan ${i + 1}`).join('|')
    },
    // Two sides of six rows each: the card keeps six per side, and one row per side is left out.
    kept: 12,
    dropped: 2
  },
  {
    kind: 'form',
    attrs: { kind: 'form', title: 'Data pengiriman', fields: 'Nama lengkap|Nomor WhatsApp|Alamat kirim' },
    hook: 'form',
    labelHook: 'label',
    long: { fields: `${LONG(220)}|Nomor WhatsApp` },
    odd: { fields: `${ODD}|Nomor WhatsApp` },
    overflow: { fields: Array.from({ length: 7 }, (_, i) => `Isian ${i + 1}`).join('|') },
    kept: 6,
    dropped: 1
  },
  {
    kind: 'trace',
    attrs: { kind: 'trace', title: 'Cara saya sampai ke jawaban', steps: 'Baca kontrak|Cari klausul denda|Tulis ringkasan' },
    hook: 'trace',
    rows: ['1. Baca kontrak', '2. Cari klausul denda', '3. Tulis ringkasan'],
    long: { steps: `${LONG(220)}|Cari klausul denda` },
    odd: { steps: `${ODD}|Cari klausul denda` },
    overflow: { steps: Array.from({ length: 9 }, (_, i) => `Bukti ${i + 1}`).join('|') },
    kept: 8,
    dropped: 1
  },
  {
    kind: 'flow',
    attrs: { kind: 'flow', title: 'Alur pengiriman', nodes: 'Kumpulkan|Olah|Kirim', details: 'Barang dikumpulkan di gudang.|Dipilah per alamat.|Kurir membawa paket.' },
    hook: 'flow',
    rows: ['1. Kumpulkan', '2. Olah', '3. Kirim'],
    long: { nodes: `${LONG(220)}|Olah|Kirim` },
    odd: { nodes: 'Kumpulkan|Olah|Kirim', details: `${ODD}|Dipilah per alamat.|Kurir membawa paket.` },
    overflow: { nodes: 'a|b|c|d|e|f|g', details: '1|2|3|4|5|6|7' },
    kept: 6,
    dropped: 1
  },
  {
    kind: 'chart',
    attrs: { kind: 'chart', title: 'Pesanan per hari', labels: 'Senin|Selasa|Rabu', values: '12|4|0', unit: 'pesanan' },
    hook: 'bar',
    rows: ['Senin12 pesanan', 'Selasa4 pesanan', 'Rabu0 pesanan'],
    long: { labels: `${LONG(220)}|Selasa|Rabu` },
    odd: { labels: `${ODD}|Selasa|Rabu` }
  },
  {
    kind: 'map',
    attrs: { kind: 'map', title: 'Titik kantor', places: 'Kantor;1.2;110.3|Rumah;1.4;110.5' },
    long: { places: `${LONG(50)};1.2;110.3` },
    refusesLong: true,
    odd: { places: `${ODD};1.2;110.3` }
  },
  {
    kind: 'interview',
    attrs: { kind: 'interview', title: 'Rencana akhir pekan', groups: 'Untuk siapa?|Berapa lama?', g1_options: 'Keluarga|Teman', g2_options: 'Sehari|Dua hari' },
    long: { groups: 'Untuk siapa?|Berapa lama?', g1_options: `${LONG(420)}|Teman` },
    refusesLong: true,
    odd: { groups: 'Untuk siapa?|Berapa lama?', g1_options: `${ODD}|Teman` }
  },
  {
    kind: 'quiz',
    attrs: { kind: 'quiz', title: 'Kuis singkat', questions: 'Ibu kota Jawa Timur?|Ibu kota Jawa Barat?', q1_options: 'Surabaya|Malang', q1_answer: 'A', q2_options: 'Bandung|Semarang', q2_answer: 'A' },
    long: { questions: `${LONG(220)}|Ibu kota Jawa Barat?`, q1_options: 'Surabaya|Malang', q1_answer: 'A', q2_options: 'Bandung|Semarang', q2_answer: 'A' },
    odd: { questions: `${ODD}|Ibu kota Jawa Barat?`, q1_options: 'Surabaya|Malang', q1_answer: 'A', q2_options: 'Bandung|Semarang', q2_answer: 'A' }
  }
]

const base = (kind: Kind, extra: Record<string, string>) => ({ version: '1', id: `fid-${kind.kind}`, ...kind.attrs, ...extra })

afterEach(() => cleanup())

describe('shape: every kind draws a card with a heading and its own rows', () => {
  for (const kind of KINDS) {
    it(`${kind.kind}: is a card, not prose, and names its subject`, () => {
      const { container } = card(base(kind, {}))
      const element = root(container)

      expect(element, 'the card rendered').not.toBeNull()
      expect(element!.getAttribute('data-aero-kind')).toBe(kind.kind)
      // Every card is the app's inline widget: one surface, no frame of its own.
      expect(styleOf(element)).toContain('var(--ui-widget-surface-background')
      expect(container.querySelector('[data-aero-title]')?.textContent).toBe(kind.attrs.title)
      // The directive syntax never reaches the reader.
      expect(textOf(element)).not.toContain('::ui')

      if (kind.rows) {
        expect(rowTexts(container, kind.hook!)).toEqual(kind.rows)
      }

      if (kind.labelHook) {
        const labels = [...container.querySelectorAll('label')].map(label => (label.querySelector('div')?.textContent ?? '').trim())
        expect(labels).toEqual(['Nama lengkap', 'Nomor WhatsApp', 'Alamat kirim'])
      }
    })
  }
})

describe('fidelity 1: a shortened piece is visible as shortened', () => {
  for (const kind of KINDS.filter(entry => !entry.refusesLong)) {
    it(`${kind.kind}: marks the piece it had to shorten`, () => {
      const { container } = card(base(kind, kind.long))
      const element = root(container)

      expect(element, 'the card still renders with one over-long piece').not.toBeNull()
      // A cut is marked where it happens, so a short answer and a shortened one never look alike.
      expect(textOf(element)).toContain('\u2026')
    })
  }

  for (const kind of KINDS.filter(entry => entry.refusesLong)) {
    it(`${kind.kind}: draws no card rather than a piece the reader cannot finish reading`, () => {
      const { container } = card(base(kind, kind.long))
      // Nothing partial is drawn: the reader keeps the model's own words instead of a cut label.
      expect(root(container)).toBeNull()
    })
  }

  for (const kind of KINDS.filter(entry => entry.overflow)) {
    it(`${kind.kind}: says how many rows the card could not show`, () => {
      const { container } = card(base(kind, kind.overflow!))
      const element = root(container)

      expect(element, 'the card still renders when the answer has one row too many').not.toBeNull()
      // The rows past the cap are dropped, and the card says so instead of reading as the whole answer.
      const shown = kind.hook ? rowTexts(container, kind.hook).length : null
      if (shown !== null) {
        expect(shown).toBeLessThanOrEqual(kind.kept!)
      }
      // The number it prints is the number it left out, so a count that drifted from the rows fails here.
      expect(textOf(element)).toContain(`${kind.dropped} lainnya tidak ditampilkan`)
    })
  }

  it('says nothing when every row fits: the line is a report, not a caption', () => {
    const steps = (n: number) => Array.from({ length: n }, (_, i) => `Langkah ${i + 1}`).join('|')

    const fits = card({ version: '1', id: 'cap-fits', kind: 'wizard', title: 'Pas delapan', steps: steps(8) })
    expect(fits.container.querySelector('[data-aero-overflow]')).toBeNull()
    cleanup()

    const over = card({ version: '1', id: 'cap-over', kind: 'wizard', title: 'Sembilan', steps: steps(9) })
    expect(textOf(over.container.querySelector('[data-aero-overflow]'))).toBe('1 lainnya tidak ditampilkan')
  })
})

describe('fidelity 2: empty is not zero', () => {
  it('chart: a zero is drawn as a zero, with its unit, and as an empty bar', () => {
    const { container } = card(base(KINDS.find(k => k.kind === 'chart')!, {}))
    const bars = [...container.querySelectorAll('[data-bar]')]
    expect(bars[2].textContent).toContain('0 pesanan')
    const fill = bars[2].querySelector('[data-bar-fill]') as HTMLElement
    expect(styleOf(fill)).toContain('width: 0%')
  })

  it('status: a row with no state says it was not checked, and never reads as ready', () => {
    const { container } = card({ version: '1', id: 'e2s', kind: 'status', title: 'Cek', items: 'Halaman depan|Form kontak:gagal' })
    const row = container.querySelector('[data-aero-row="status"]')!
    expect(row.getAttribute('data-tone')).toBe('wait')
    expect(row.textContent).toContain('belum dicek')
    expect(container.textContent).not.toContain('Semua 2 beres')
  })

  it('compare: a cell a side did not fill says so instead of reading as a value', () => {
    const { container } = card({
      version: '1',
      id: 'e2c',
      kind: 'compare',
      title: 'Dua',
      left: 'Harga: 1|Garansi: 1 tahun|Berat: 2 kg',
      right: 'Harga: 2|Garansi: 2 tahun'
    })
    expect(rowTexts(container, 'compare')).toEqual(['1', '2', '1 tahun', '2 tahun', '2 kg', 'tidak ada data'])
  })

  it('table: a row with an empty cell is not shown as a row of blanks', () => {
    const { container } = card({ version: '1', id: 'e2t', kind: 'table', title: 'Toko', columns: 'Nama|Harga (Rp)', rows: 'Plaza;;Era Blue;1' })
    expect(container.querySelector('[data-aero-kind]')).toBeNull()
  })
})

describe('fidelity 3: the order the answer sent is the order the card shows', () => {
  it('every kind keeps its rows in the order they arrived', () => {
    for (const kind of KINDS.filter(entry => entry.rows)) {
      const { container } = card(base(kind, {}))
      expect(rowTexts(container, kind.hook!), `${kind.kind} order`).toEqual(kind.rows)
      cleanup()
    }
  })

  it('compare keeps the two sides aligned row for row', () => {
    const { container } = card(base(KINDS.find(k => k.kind === 'compare')!, {}))
    const labels = [...container.querySelectorAll('[data-aero-label-column]')].map(cell => (cell.textContent ?? '').trim())
    expect(labels).toEqual(['Harga', 'Garansi'])
  })
})

describe('fidelity 4: a number keeps its unit', () => {
  it('chart: writes every value with the unit the answer declared', () => {
    const { container } = card(base(KINDS.find(k => k.kind === 'chart')!, {}))
    expect(rowTexts(container, 'bar')).toEqual(['Senin12 pesanan', 'Selasa4 pesanan', 'Rabu0 pesanan'])
  })

  it('chart: invents no unit when the answer declared none', () => {
    const { container } = card({ version: '1', id: 'u2', kind: 'chart', title: 'Pesanan', labels: 'Senin', values: '12' })
    expect(container.textContent).toContain('Senin12')
    expect(container.textContent).not.toContain('Senin12 ')
  })

  it('table: a number takes the unit its own column declares, and no other', () => {
    const { container } = card({ version: '1', id: 'u3', kind: 'table', title: 'Toko', columns: 'Nama|Berat (kg)', rows: 'Plaza;1.234' })
    expect(container.textContent).toContain('1.234 kg')
    expect(container.textContent).not.toContain('Rp')
  })

  it('compare: a number reaches the card exactly as sent, with its unit', () => {
    const { container } = card(base(KINDS.find(k => k.kind === 'compare')!, {}))
    expect(rowTexts(container, 'compare')).toContain('Rp8.299.000')
    expect(rowTexts(container, 'compare')).toContain('1 tahun')
  })
})

describe('fidelity 5: odd characters stay text', () => {
  for (const kind of KINDS) {
    it(`${kind.kind}: keeps markup, quotes and emoji as words, never as elements`, () => {
      const { container } = card(base(kind, kind.odd))
      const element = root(container)

      expect(element, 'the card renders with odd characters in it').not.toBeNull()
      // The angle brackets are words on screen, so no element was built from them.
      expect(element!.querySelector('b, i, script, img, a[href^="javascript"]')).toBeNull()
      expect(textOf(element)).toContain('<b>tebal</b>')
      expect(textOf(element)).toContain('& "kutip"')
      expect(textOf(element)).toContain('\ud83d\ude00')
      // No mojibake: the text is the text, not a replacement character or a broken escape.
      expect(textOf(element)).not.toContain('\ufffd')
      expect(textOf(element)).not.toContain('\\u')
    })
  }
})

describe('fidelity 6: no field the data did not contain', () => {
  for (const kind of KINDS) {
    it(`${kind.kind}: draws no heading when the answer carried no title`, () => {
      const { container } = card({ ...base(kind, {}), title: '' })
      expect(container.querySelector('[data-aero-title]')).toBeNull()
    })
  }

  it('chart: no source line when the answer named no source', () => {
    const { container } = card({ version: '1', id: 'i2', kind: 'chart', title: 'Pesanan', labels: 'Senin', values: '12' })
    expect(container.textContent).not.toContain('Sumber:')
  })

  it('map: a place without a note is its name alone, with no invented suffix', () => {
    const { container } = card({ version: '1', id: 'i3', kind: 'map', title: 'Titik', places: 'Kantor;1.2;110.3' })
    expect(textOf(root(container))).toContain('Kantor')
    expect(textOf(root(container))).not.toContain('Kantor - ')
  })

  it('status: a state the answer never gave is never invented as a real one', () => {
    const { container } = card({ version: '1', id: 'i4', kind: 'status', title: 'Cek', items: 'Halaman depan' })
    expect(container.textContent).not.toContain('siap')
    expect(container.textContent).not.toContain('gagal')
  })
})
