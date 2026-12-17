// @vitest-environment jsdom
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

// The mock only has to satisfy the SDK's registration shape; the types are not what these tests assert.
type RegisterArg = Parameters<typeof aero.register>[0]
aero.register({
  storage: { get: () => null, set: () => {} },
  register: (contribution: { data: { name: string; render: (props: Directive) => unknown } }) => {
    if (contribution.data.name === 'ui') {
      renderDirective = contribution.data.render
    }
  }
} as unknown as RegisterArg)

const card = (attrs: Record<string, string>) =>
  render(<>{renderDirective!({ attrs, source: '', streaming: false, sessionId: 'owner-A' })}</>)

const styleOf = (element: Element | null) => (element?.getAttribute('style') ?? '').replace(/\s+/g, ' ')
const bodyRows = (root: HTMLElement) => [...root.querySelectorAll('tbody tr')] as HTMLElement[]
const cellsOf = (row: HTMLElement) => [...row.children].map((cell) => (cell.textContent ?? '').trim())

const COLUMNS = 'Toko|Harga (Rp)|Stok (unit)'
const ROWS = 'Plaza IT;8.450.000;12|Era Blue;8.900.000;3|Tokopedia;8.299.000;41'

afterEach(() => cleanup())

describe('table card: the answer is visible without comparing every number', () => {
  it('names the cheapest row in words instead of a bare mark', () => {
    const { container } = card({ version: '1', id: 't1', kind: 'table', title: 'Tiga toko', columns: COLUMNS, rows: ROWS })
    const cheapest = bodyRows(container).find((row) => (row.textContent ?? '').includes('Tokopedia'))
    expect(cheapest?.textContent).toContain('termurah')
  })

  it('keeps a fixed grid with numbers right-aligned', () => {
    const { container } = card({ version: '1', id: 't2', kind: 'table', title: 'Tiga toko', columns: COLUMNS, rows: ROWS })
    expect(styleOf(container.querySelector('table'))).toContain('table-layout: fixed')
    const first = bodyRows(container)[0]
    expect(styleOf(first.children[1])).toContain('text-align: right')
  })

  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 't3', kind: 'table', title: 'Tiga toko', columns: COLUMNS, rows: ROWS })
    const surface = container.firstElementChild as HTMLElement
    expect(styleOf(surface)).toContain('var(--ui-widget-surface-background')
  })
})

describe('table card: it shows the numbers it was given', () => {
  it('keeps the row order and leaves every number as written', () => {
    const { container } = card({ version: '1', id: 't4', kind: 'table', title: 'Tiga toko', columns: COLUMNS, rows: ROWS })
    const rows = bodyRows(container).map(cellsOf)
    expect(rows[0][0]).toContain('Plaza IT')
    expect(rows[1][0]).toContain('Era Blue')
    expect(rows[2][0]).toContain('Tokopedia')
    expect(rows[2][1]).toBe('Rp8.299.000')
    expect(container.textContent).not.toContain('8299000')
  })

  it('keeps the unit the column declares and does not invent one', () => {
    const { container } = card({ version: '1', id: 't5', kind: 'table', title: 'Tiga toko', columns: COLUMNS, rows: ROWS })
    expect(cellsOf(bodyRows(container)[0])[2]).toBe('12 unit')
  })

  it('drops a blank row instead of losing the table', () => {
    const { container } = card({ version: '1', id: 't6', kind: 'table', title: 'Tiga toko', columns: COLUMNS, rows: 'Plaza IT;8.450.000;12||Era Blue;8.900.000;3' })
    expect(bodyRows(container)).toHaveLength(2)
    expect(container.textContent).toContain('Era Blue')
  })

  it('keeps quotes, ampersands, angle brackets and emoji as text', () => {
    const label = 'Toko "A" & <b>B</b> \u{1F6D2}'
    const { container } = card({ version: '1', id: 't7', kind: 'table', title: 'Toko', columns: 'Nama|Harga (Rp)', rows: `${label};8.299.000` })
    expect(container.textContent).toContain(label)
    expect(container.querySelector('b')).toBeNull()
  })

  // A row that cannot be shown means no card at all: a box holding one sentence reads as a broken card.
  it('draws no card at all when a row has the wrong number of cells', () => {
    const { container } = card({ version: '1', id: 't8', kind: 'table', title: 'Toko', columns: 'Nama|Harga (Rp)', rows: 'Plaza IT' })
    expect(container.firstElementChild).toBeNull()
  })
})

describe('table card: it never changes a number it was given', () => {
  it('shows a price exactly as sent, even one that looks like a thousands group', () => {
    const { container } = card({ version: '1', id: 't9', kind: 'table', title: 'Dua toko', columns: 'Toko|Harga (Rp)', rows: 'Plaza IT;1.2345|Era Blue;8.900.000' })
    const text = container.textContent ?? ''
    expect(text).toContain('1.2345')
    expect(text).not.toContain('12.345')
  })

  it('keeps a decimal comma a decimal comma', () => {
    const { container } = card({ version: '1', id: 't10', kind: 'table', title: 'Dua toko', columns: 'Toko|Harga (Rp)', rows: 'Plaza IT;12,5|Era Blue;8.900.000' })
    expect(container.textContent).toContain('12,5')
    expect(container.textContent).not.toContain('125')
  })

  it('never calls a row without a readable price the cheapest', () => {
    const { container } = card({ version: '1', id: 't11', kind: 'table', title: 'Tiga toko', columns: 'Toko|Harga (Rp)', rows: 'Gratis;gratis|Era Blue;8.900.000|Tokopedia;8.299.000' })
    const rows = bodyRows(container)
    const free = rows.find((row) => (row.textContent ?? '').includes('Gratis'))
    const cheapest = rows.find((row) => (row.textContent ?? '').includes('Tokopedia'))
    expect(free?.textContent).not.toContain('termurah')
    expect(cheapest?.textContent).toContain('termurah')
  })

  it('marks nobody when two rows tie for cheapest', () => {
    const { container } = card({ version: '1', id: 't12', kind: 'table', title: 'Dua toko', columns: 'Toko|Harga (Rp)', rows: 'Plaza IT;8.299.000|Era Blue;8.299.000' })
    expect(container.textContent).not.toContain('termurah')
  })
})
