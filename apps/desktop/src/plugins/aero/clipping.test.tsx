// @vitest-environment jsdom
// Anything the card has to shorten is marked with "…", so a short answer can never be mistaken for a
// shortened one. These tests cover the four places the audit found shortening without a mark.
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
const LONG = 'Kirim sekarang juga ' + 'dengan data yang sudah lengkap '.repeat(6)

afterEach(() => cleanup())

describe('clipping: a shortened label is marked', () => {
  it('marks a form submit label it had to shorten', () => {
    const { container } = card({ version: '1', id: 'c1', kind: 'form', title: 'Data', fields: 'Nama|Alamat', submit: LONG })
    expect(container.querySelector('button')?.textContent).toContain('\u2026')
})

  it('marks an interview submit label it had to shorten', () => {
    const { container } = card({ version: '1', id: 'c2', kind: 'interview', title: 'Rencana', groups: 'Untuk siapa?', g1_options: 'Keluarga|Teman', submit: LONG })
    const button = [...container.querySelectorAll('button')].pop()
    expect(button?.textContent).toContain('\u2026')
  })

  it('marks a chart unit and source it had to shorten', () => {
    const { container } = card({ version: '1', id: 'c3', kind: 'chart', title: 'Harian', labels: 'Senin|Selasa', values: '12|4', unit: LONG, source: LONG })
    expect(container.textContent).toContain('\u2026')
  })

  it('marks a quiz explanation it had to shorten', () => {
    const { container } = card({ version: '1', id: 'c4', kind: 'quiz', title: 'Kuis', questions: 'Berapa?', q1_options: 'Satu|Dua', q1_answer: 'A', q1_explain: LONG })
    fireEvent.click([...container.querySelectorAll('[data-state]')][0])
    expect(container.textContent).toContain('\u2026')
  })
})
