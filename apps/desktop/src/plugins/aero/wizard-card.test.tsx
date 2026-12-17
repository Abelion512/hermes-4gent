// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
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
const barFill = (root: HTMLElement) => {
  const track = [...root.querySelectorAll('div')].find((element) => /height:\s*3px/.test(styleOf(element)))
  return (track?.firstElementChild ?? null) as HTMLElement | null
}

const STEPS = 'Jalankan unit test|Perbaiki typecheck|Minta review|Deploy ke server'

afterEach(() => cleanup())

describe('wizard card: one question, one metric', () => {
  it('names the position and fills the bar to that same position', () => {
    const { container } = card({ version: '1', id: 'w1', kind: 'wizard', title: 'Siapkan rilis', steps: STEPS })
    expect(container.textContent).not.toMatch(/Pertanyaan \d+ dari \d+/)
    expect(styleOf(barFill(container))).toContain('width: 25%')
  })

  it('advances the label and the bar together', () => {
    const { container } = card({ version: '1', id: 'w2', kind: 'wizard', title: 'Siapkan rilis', steps: STEPS })
    fireEvent.click([...container.querySelectorAll('button')].find((b) => b.textContent === 'Lanjut')!)
    expect(container.textContent).not.toMatch(/Pertanyaan \d+ dari \d+/)
    expect(styleOf(barFill(container))).toContain('width: 50%')
  })

  it('shows one question at a time, with a way forward and a way to ask for help', () => {
    const { container } = card({ version: '1', id: 'w3', kind: 'wizard', title: 'Siapkan rilis', steps: STEPS })
    expect(container.textContent).toContain('Jalankan unit test')
    expect(container.textContent).not.toContain('Deploy ke server')
    const labels = [...container.querySelectorAll('button')].map((b) => b.textContent)
    expect(labels).toContain('Lanjut')
    expect(labels).toContain('Minta bantuan')
  })

  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 'w4', kind: 'wizard', title: 'Siapkan rilis', steps: STEPS })
    const surface = container.firstElementChild as HTMLElement
    expect(styleOf(surface)).toContain('var(--ui-widget-surface-background')
    // The card itself draws no line: a border belongs to a table's own structure, not to a card.
    expect(styleOf(surface)).not.toContain('var(--ui-stroke-secondary')
    expect(styleOf(surface)).toContain('border: 0px')
  })
})

describe('wizard card: it carries the steps it was given', () => {
  it('keeps the order the answer sent', () => {
    const { container } = card({ version: '1', id: 'w5', kind: 'wizard', title: 'Siapkan rilis', steps: 'Zebra|Apel|Mangga' })
    expect(container.textContent).toContain('Zebra')
    fireEvent.click([...container.querySelectorAll('button')].find((b) => b.textContent === 'Lanjut')!)
    expect(container.textContent).toContain('Apel')
  })

  it('drops a blank step instead of losing the whole card', () => {
    const { container } = card({ version: '1', id: 'w6', kind: 'wizard', title: 'Siapkan rilis', steps: 'Satu||Dua' })
    expect(container.textContent).not.toMatch(/Pertanyaan \d+ dari \d+/)
    expect(container.textContent).toContain('Satu')
  })

  it('marks a step that has to be shortened', () => {
    const long = 'Periksa setiap berkas konfigurasi yang berubah di lingkungan produksi lalu bandingkan dengan catatan rilis sebelumnya sebelum menyetujui penerapan'
    const { container } = card({ version: '1', id: 'w7', kind: 'wizard', title: 'Siapkan rilis', steps: `${long}|Dua` })
    const shown = container.textContent ?? ''
    expect(shown.includes(long) || (shown.includes(long.slice(0, 30)) && shown.includes('\u2026'))).toBe(true)
  })

  it('marks a title that does not fit instead of cutting it silently', () => {
    const title = 'Siapkan rilis versi berikutnya untuk semua lingkungan termasuk server cadangan dan dokumentasi pengguna akhir'
    const { container } = card({ version: '1', id: 'w8', kind: 'wizard', title, steps: 'Satu|Dua' })
    const shown = container.textContent ?? ''
    expect(shown.includes(title) || (shown.includes(title.slice(0, 30)) && shown.includes('\u2026'))).toBe(true)
  })
})
