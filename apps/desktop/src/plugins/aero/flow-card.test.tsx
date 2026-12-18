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
aero.register({ storage: { get: () => null, set: () => {} }, register: (c: { data: { name: string; render: (p: Directive) => unknown } }) => { if (c.data.name === 'ui') { renderDirective = c.data.render } } } as unknown as RegisterArg)
const card = (attrs: Record<string, string>) => render(<>{renderDirective!({ attrs, source: '', streaming: false, sessionId: 'owner-A' })}</>)
const styleOf = (el: Element | null) => (el?.getAttribute('style') ?? '').replace(/\s+/g, '')

const NODES = 'Kumpulkan berkas|Periksa isinya|Kirim ke kurir'
const DETAILS = 'ambil dari folder|cek tanda tangan|paket keluar hari ini'

afterEach(() => cleanup())

describe('flow card: the stages read in order', () => {
  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 'fl1', kind: 'flow', title: 'Alur kirim', nodes: NODES, details: DETAILS })
    expect(styleOf(container.firstElementChild)).toContain('var(--ui-widget-surface-background')
})

  it('keeps the stage order and shows each stage with its own explanation', () => {
    const { container } = card({ version: '1', id: 'fl2', kind: 'flow', title: 'Alur kirim', nodes: NODES, details: DETAILS })
    const text = container.textContent ?? ''
    expect(text.indexOf('Kumpulkan berkas')).toBeLessThan(text.indexOf('Periksa isinya'))
    expect(text.indexOf('Periksa isinya')).toBeLessThan(text.indexOf('Kirim ke kurir'))
    // The card shows one stage's explanation at a time: the first stage opens with its own words.
    expect(text).toContain('ambil dari folder')
    fireEvent.click([...container.querySelectorAll('button')].find((b) => /Periksa isinya/.test(b.textContent ?? '')) as HTMLElement)
    expect(container.textContent).toContain('cek tanda tangan')
  })

  it('keeps quotes, ampersands, angle brackets and emoji as text', () => {
    const label = 'Buka "berkas" & <b>lampiran</b> \u{1F4C1}'
    const { container } = card({ version: '1', id: 'fl3', kind: 'flow', title: 'Alur kirim', nodes: `${label}|Kirim`, details: 'a|b' })
    expect(container.textContent).toContain(label)
    expect(container.querySelector('b')).toBeNull()
  })

  it('does not invent a stage the answer never had', () => {
    const { container } = card({ version: '1', id: 'fl4', kind: 'flow', title: 'Alur kirim', nodes: 'Satu|Dua', details: 'a|b' })
    expect(container.textContent).not.toContain('Kirim ke kurir')
  })
})
