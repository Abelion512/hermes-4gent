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
aero.register({ storage: { get: () => null, set: () => {} }, register: (c: { data: { name: string; render: (p: Directive) => unknown } }) => { if (c.data.name === 'ui') { renderDirective = c.data.render } } } as unknown as RegisterArg)
const card = (attrs: Record<string, string>) => render(<>{renderDirective!({ attrs, source: '', streaming: false, sessionId: 'owner-A' })}</>)
const styleOf = (el: Element | null) => (el?.getAttribute('style') ?? '').replace(/\s+/g, '')

afterEach(() => cleanup())

describe('map card: each place keeps its own name and pin', () => {
  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 'mp1', kind: 'map', title: 'Lokasi', places: 'Kantor;1.2;110.3|Rumah;1.4;110.5' })
    expect(styleOf(container.firstElementChild)).toContain('var(--ui-widget-surface-background')
})

  it('keeps the place order and one frame per place', () => {
    const { container } = card({ version: '1', id: 'mp2', kind: 'map', title: 'Lokasi', places: 'Kantor;1.2;110.3|Rumah;1.4;110.5|Gudang;1.6;110.7' })
    const frames = [...container.querySelectorAll('iframe')].map((node) => node.getAttribute('src') ?? '')
    expect(frames).toHaveLength(3)
    expect(frames[0]).toContain('1.2,110.3')
    expect(frames[2]).toContain('1.6,110.7')
  })

  it('keeps a name with quotes, ampersands and angle brackets as text', () => {
    const name = 'Toko "A" & <b>B</b>'
    const { container } = card({ version: '1', id: 'mp3', kind: 'map', title: 'Lokasi', places: `${name};1.2;110.3` })
    expect(container.textContent).toContain(name)
    expect(container.querySelector('b')).toBeNull()
  })

  it('refuses a place without a real coordinate instead of pinning it at zero', () => {
    const { container } = card({ version: '1', id: 'mp4', kind: 'map', title: 'Lokasi', places: 'Kantor;;' })
    expect(container.querySelector('iframe')).toBeNull()
  })
})
