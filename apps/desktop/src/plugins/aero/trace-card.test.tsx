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
const steps = (root: HTMLElement) => [...root.querySelectorAll('[data-step]')] as HTMLElement[]

const STEPS =
  'Baca berkas kontrak yang dikirim klien|Cari klausul denda di bagian 4|Bandingkan dengan versi tahun lalu|Tulis ringkasan tiga baris'

afterEach(() => cleanup())

describe('trace card: what the agent did, in order', () => {
  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 'tr1', kind: 'trace', title: 'Cara saya sampai ke jawaban', steps: STEPS })
    expect(styleOf(container.firstElementChild)).toContain('var(--ui-widget-surface-background')
  })

  it('counts the steps in plain words, not in node jargon', () => {
    const { container } = card({ version: '1', id: 'tr2', kind: 'trace', title: 'Cara saya sampai ke jawaban', steps: STEPS })
    expect(container.querySelector('summary')?.textContent).toContain('4 langkah')
    expect(container.textContent).not.toMatch(/node/i)
  })

  it('numbers every step so the order reads at a glance', () => {
    const { container } = card({ version: '1', id: 'tr3', kind: 'trace', title: 'Cara saya sampai ke jawaban', steps: STEPS })
    const list = steps(container)
    expect(list).toHaveLength(4)
    expect(list[0].textContent).toMatch(/^1\./)
    expect(list[3].textContent).toMatch(/^4\./)
  })
})

describe('trace card: it keeps the words it was given', () => {
  it('keeps the step order', () => {
    const { container } = card({ version: '1', id: 'tr4', kind: 'trace', title: 'Cara saya sampai ke jawaban', steps: STEPS })
    const text = steps(container).map((step) => step.textContent ?? '')
    expect(text[0]).toContain('Baca berkas kontrak')
    expect(text[1]).toContain('klausul denda')
    expect(text[3]).toContain('ringkasan tiga baris')
  })

  it('marks a step it had to shorten instead of cutting it quietly', () => {
    const long = 'Periksa ' + 'sangat panjang '.repeat(40)
    const { container } = card({ version: '1', id: 'tr5', kind: 'trace', title: 'Cara saya sampai ke jawaban', steps: `Langkah pertama|${long}` })
    const shown = steps(container)[1].textContent ?? ''
    expect(shown).toContain('\u2026')
    expect(shown.length).toBeLessThan(long.length)
  })

  it('drops a blank step and keeps the rest numbered without a gap', () => {
    const { container } = card({ version: '1', id: 'tr6', kind: 'trace', title: 'Cara saya sampai ke jawaban', steps: 'Satu||Dua|Tiga' })
    const list = steps(container)
    expect(list).toHaveLength(3)
    expect(list[2].textContent).toMatch(/^3\./)
    expect(container.textContent).not.toContain('4 langkah')
  })

  it('keeps quotes, ampersands, angle brackets and emoji as text', () => {
    const label = 'Buka "berkas" & <b>lampiran</b> \u{1F4C4}'
    const { container } = card({ version: '1', id: 'tr7', kind: 'trace', title: 'Cara saya sampai ke jawaban', steps: label })
    expect(container.textContent).toContain(label)
    expect(container.querySelector('b')).toBeNull()
  })

  it('draws no card at all when there are no steps', () => {
    const { container } = card({ version: '1', id: 'tr8', kind: 'trace', title: 'Cara saya sampai ke jawaban', steps: '' })
    expect(container.firstElementChild).toBeNull()
  })
})
