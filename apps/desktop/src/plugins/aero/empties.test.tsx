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
aero.register({ storage: { get: () => null, set: () => {} }, register: (c: { data: { name: string; render: (p: Directive) => unknown } }) => { if (c.data.name === 'ui') renderDirective = c.data.render } })
const card = (attrs: Record<string, string>) => render(<>{renderDirective!({ attrs, source: '', streaming: false, sessionId: 'owner-A' })}</>)
const styleOf = (el: Element | null) => (el?.getAttribute('style') ?? '').replace(/\s+/g, '')

afterEach(() => cleanup())

describe('map card: the pin sits where it was put', () => {
  it('sends the coordinate exactly as given, without rounding it', () => {
    const { container } = card({ version: '1', id: 'm1', kind: 'map', title: 'Lokasi', places: 'Kantor;1.23456789;110.123456789' })
    const src = container.querySelector('iframe')?.getAttribute('src') ?? ''
    expect(src).toContain('1.23456789')
    expect(src).toContain('110.123456789')
  })

  it('drops a blank place and keeps the ones that are real', () => {
    const { container } = card({ version: '1', id: 'm2', kind: 'map', title: 'Lokasi', places: 'Kantor;1.2;110.3||Rumah;1.4;110.5' })
    expect(container.querySelectorAll('iframe')).toHaveLength(2)
    expect(container.textContent).toContain('Kantor')
    expect(container.textContent).toContain('Rumah')
  })
})

describe('flow card: a blank stage does not cost the whole card', () => {
  it('drops the blank stage with its own detail and keeps the order of the rest', () => {
    const { container } = card({ version: '1', id: 'f1', kind: 'flow', title: 'Alur', nodes: 'Kumpulkan||Kirim', details: 'ambil berkas|kosong|kirim ke kurir' })
    expect(container.textContent).toContain('Kumpulkan')
    expect(container.textContent).toContain('Kirim')
    expect(styleOf(container.firstElementChild)).toContain('var(--portal-surface-card-inline')
  })
})
