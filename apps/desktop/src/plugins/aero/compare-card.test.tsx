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
const side = (root: HTMLElement, name: 'left' | 'right') => root.querySelector(`[data-side="${name}"]`) as HTMLElement | null
const rowsOf = (root: HTMLElement, name: 'left' | 'right') =>
  [...root.querySelectorAll(`[data-side="${name}"][data-row]`)] as HTMLElement[]

const LEFT = 'Harga: Rp8.299.000|Garansi: 1 tahun|Kirim dari Surabaya: 2 hari'
const RIGHT = 'Harga: Rp8.450.000|Garansi: 2 tahun|Kirim dari Surabaya: 1 hari'

afterEach(() => cleanup())

describe('compare card: two sides you can read across', () => {
  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 'cp1', kind: 'compare', title: 'Dua toko', left: LEFT, right: RIGHT, pick: 'right' })
    expect(styleOf(container.firstElementChild)).toContain('var(--ui-widget-surface-background')
  })

  it('keeps the two sides aligned row for row', () => {
    const { container } = card({ version: '1', id: 'cp2', kind: 'compare', title: 'Dua toko', left: LEFT, right: RIGHT, pick: 'right' })
    const left = rowsOf(container, 'left')
    const right = rowsOf(container, 'right')
    expect(left).toHaveLength(3)
    expect(right).toHaveLength(3)
    expect(left[1].getAttribute('data-row')).toBe(right[1].getAttribute('data-row'))
    // The label is written once, in the column before the sides, and never repeated on either side.
    const labels = [...container.querySelectorAll('[data-aero-label-column]')].map((n) => n.textContent)
    expect(labels).toContain('Garansi')
    expect(left[1].textContent).not.toContain('Garansi')
    expect(right[1].textContent).not.toContain('Garansi')
  })

  it('names the picked side in words on its own line, not glued to the column letter', () => {
    const { container } = card({ version: '1', id: 'cp3', kind: 'compare', title: 'Dua toko', left: LEFT, right: RIGHT, pick: 'right' })
    const markers = [...container.querySelectorAll('[data-aero-pick]')].map((n) => n.textContent?.trim())
    expect(markers).toEqual(['', 'dipilih'])
    // it is its own element, not part of the side's rows
    expect(side(container, 'right')?.textContent).not.toMatch(/dipilih/i)
  })
})

describe('compare card: the pick marker speaks the same language as the choice card', () => {
  it('marks the picked side in ink, never in the accent', () => {
    const { container } = card({ version: '1', id: 'cp9', kind: 'compare', title: 'Dua toko', left: LEFT, right: RIGHT, pick: 'right' })
    const marker = container.querySelector('[data-aero-pick="right"]')
    expect(marker?.textContent?.trim()).toBe('dipilih')
    expect(styleOf(marker!)).toContain('var(--ui-text-primary')
    expect(container.innerHTML).not.toContain('accent')
  })
})

describe('compare card: it shows the numbers it was given', () => {
  it('keeps the row order on both sides', () => {
    const { container } = card({ version: '1', id: 'cp4', kind: 'compare', title: 'Dua toko', left: LEFT, right: RIGHT, pick: 'left' })
    expect(rowsOf(container, 'left')[0].textContent).toContain('Rp8.299.000')
    expect(rowsOf(container, 'left')[2].textContent).toContain('2 hari')
    expect(rowsOf(container, 'right')[2].textContent).toContain('1 hari')
    expect(container.textContent).not.toContain('8299000')
  })

  it('marks the cell a side did not fill instead of leaving it blank', () => {
    const { container } = card({ version: '1', id: 'cp5', kind: 'compare', title: 'Dua toko', left: LEFT, right: 'Harga: Rp8.450.000|Garansi: 2 tahun', pick: 'left' })
    const right = rowsOf(container, 'right')
    expect(right).toHaveLength(3)
    expect(right[2].textContent).toMatch(/tidak ada data/i)
  })

  it('marks a row it had to shorten instead of cutting it quietly', () => {
    const long = 'Catatan: ' + 'panjang sekali '.repeat(30)
    const { container } = card({ version: '1', id: 'cp6', kind: 'compare', title: 'Dua toko', left: `Harga: Rp8.299.000|${long}`, right: RIGHT, pick: 'left' })
    const shown = rowsOf(container, 'left')[1].textContent ?? ''
    expect(shown).toContain('\u2026')
    expect(shown.length).toBeLessThan(long.length)
  })

  it('keeps quotes, ampersands, angle brackets and emoji as text', () => {
    const label = 'Toko "A" & <b>B</b> \u{1F6D2}'
    const { container } = card({ version: '1', id: 'cp7', kind: 'compare', title: 'Dua toko', left: `${label}|Garansi: 1 tahun`, right: `${label}|Garansi: 2 tahun`, pick: 'left' })
    expect(container.textContent).toContain(label)
    expect(container.querySelector('b')).toBeNull()
  })

  it('draws no card at all when a side is too short to compare', () => {
    const { container } = card({ version: '1', id: 'cp8', kind: 'compare', title: 'Dua toko', left: LEFT, right: 'Harga: Rp8.450.000', pick: 'left' })
    expect(container.firstElementChild).toBeNull()
  })
})
