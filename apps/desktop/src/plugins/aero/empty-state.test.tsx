// @vitest-environment jsdom
// The rule that replaced "keep the card and explain": when the data is not there, the card is not
// drawn at all. No box, no frame, no surface. The answer stays the model's text in the chat.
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

afterEach(() => cleanup())

const EMPTY: Array<[string, Record<string, string>]> = [
  ['choice', { kind: 'choice', title: 'Pilih' }],
  ['status', { kind: 'status', title: 'Cek' }],
  ['table', { kind: 'table', title: 'Toko' }],
  ['wizard', { kind: 'wizard', title: 'Rilis' }],
  ['trace', { kind: 'trace', title: 'Kenapa' }],
  ['compare', { kind: 'compare', title: 'Dua' }],
  ['form', { kind: 'form', title: 'Data' }],
  ['chart', { kind: 'chart', title: 'Harian' }],
  ['interview', { kind: 'interview', title: 'Rencana' }],
  ['quiz', { kind: 'quiz', title: 'Kuis' }],
  ['flow', { kind: 'flow', title: 'Alur' }],
  ['map', { kind: 'map', title: 'Lokasi' }]
]

describe('empty data: the card is not drawn at all', () => {
  it.each(EMPTY)('%s renders nothing in the DOM when its data is missing', (_name, attrs) => {
    const { container } = card({ version: '1', id: 'e1', ...attrs })
    expect(container.firstElementChild).toBeNull()
    expect(container.textContent).toBe('')
})
})

describe('empty data: one blank entry alone does not empty the card', () => {
  it('still draws the card when enough real rows are left', () => {
    const { container } = card({ version: '1', id: 'e2', kind: 'table', title: 'Toko', columns: 'Toko|Harga (Rp)', rows: 'A;8.299.000||B;8.450.000' })
    expect(container.firstElementChild).not.toBeNull()
    expect(container.textContent).toContain('A')
    expect(container.textContent).toContain('B')
  })
})
