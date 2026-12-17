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
const bars = (root: HTMLElement) => [...root.querySelectorAll('[data-bar]')] as HTMLElement[]
const fillOf = (bar: HTMLElement) => bar.querySelector('[data-bar-fill]') as HTMLElement | null

const LABELS = 'Senin|Selasa|Rabu'
const VALUES = '12|4|0'

afterEach(() => cleanup())

describe('chart card: the shape of the answer is visible', () => {
  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 'ch1', kind: 'chart', title: 'Pesanan per hari', labels: LABELS, values: VALUES, unit: 'pesanan' })
    expect(styleOf(container.firstElementChild)).toContain('var(--ui-widget-surface-background')
  })

  it('draws a bar for every label, in the order given', () => {
    const { container } = card({ version: '1', id: 'ch2', kind: 'chart', title: 'Pesanan per hari', labels: LABELS, values: VALUES, unit: 'pesanan' })
    const list = bars(container)
    expect(list).toHaveLength(3)
    expect(list[0].textContent).toContain('Senin')
    expect(list[1].textContent).toContain('Selasa')
    expect(list[2].textContent).toContain('Rabu')
  })

  it('scales every bar against the largest value, so the longest bar is full', () => {
    const { container } = card({ version: '1', id: 'ch3', kind: 'chart', title: 'Pesanan per hari', labels: LABELS, values: VALUES, unit: 'pesanan' })
    expect(styleOf(fillOf(bars(container)[0]))).toContain('width: 100%')
    expect(styleOf(fillOf(bars(container)[1]))).toContain('width: 33')
  })

  it('paints the bars in ink, never in the accent', () => {
    const { container } = card({ version: '1', id: 'ch4', kind: 'chart', title: 'Pesanan per hari', labels: LABELS, values: VALUES, unit: 'pesanan' })
    expect(styleOf(fillOf(bars(container)[0]))).toContain('var(--ui-text-primary')
    expect(container.innerHTML).not.toContain('accent')
  })
})

describe('chart card: it shows the numbers it was given', () => {
  it('writes every value with its unit', () => {
    const { container } = card({ version: '1', id: 'ch5', kind: 'chart', title: 'Pesanan per hari', labels: LABELS, values: VALUES, unit: 'pesanan' })
    expect(bars(container)[0].textContent).toContain('12 pesanan')
    expect(bars(container)[1].textContent).toContain('4 pesanan')
  })

  it('does not invent a unit when none was given', () => {
    const { container } = card({ version: '1', id: 'ch6', kind: 'chart', title: 'Pesanan per hari', labels: LABELS, values: VALUES })
    expect(bars(container)[0].textContent).toContain('12')
    expect(bars(container)[0].textContent).not.toMatch(/12\s+\S/)
  })

  it('keeps a zero a zero: an empty bar that still says 0', () => {
    const { container } = card({ version: '1', id: 'ch7', kind: 'chart', title: 'Pesanan per hari', labels: LABELS, values: VALUES, unit: 'pesanan' })
    const zero = bars(container)[2]
    expect(zero.textContent).toContain('0')
    expect(styleOf(fillOf(zero))).toContain('width: 0%')
  })

  it('names the source when it was given and stays quiet when it was not', () => {
    const withSource = card({ version: '1', id: 'ch8', kind: 'chart', title: 'Pesanan per hari', labels: LABELS, values: VALUES, source: 'Rekap toko 14 Des' })
    expect(withSource.container.textContent).toContain('Sumber: Rekap toko 14 Des')
    cleanup()
    const without = card({ version: '1', id: 'ch9', kind: 'chart', title: 'Pesanan per hari', labels: LABELS, values: VALUES })
    expect(without.container.textContent).not.toContain('Sumber:')
  })

  it('marks a label it had to shorten instead of cutting it quietly', () => {
    const long = 'Cabang ' + 'sangat panjang '.repeat(30)
    const { container } = card({ version: '1', id: 'ch10', kind: 'chart', title: 'Pesanan per hari', labels: `${long}|Rabu`, values: '12|4' })
    expect(bars(container)[0].textContent).toContain('\u2026')
  })

  it('keeps quotes, ampersands, angle brackets and emoji as text', () => {
    const label = 'Toko "A" & <b>B</b> \u{1F4CA}'
    const { container } = card({ version: '1', id: 'ch11', kind: 'chart', title: 'Pesanan per hari', labels: label, values: '12' })
    expect(container.textContent).toContain(label)
    expect(container.querySelector('b')).toBeNull()
  })

  it('draws no card at all when the numbers are missing', () => {
    const { container } = card({ version: '1', id: 'ch13', kind: 'chart', title: 'Pesanan per hari' })
    expect(container.firstElementChild).toBeNull()
  })

  it('draws nothing to chart when the answer carries no numbers', () => {
    const { container } = card({ version: '1', id: 'ch12', kind: 'chart', title: 'Pesanan per hari', labels: '', values: '' })
    expect(container.firstElementChild).toBeNull()
  })
})
