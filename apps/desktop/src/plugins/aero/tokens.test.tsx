// @vitest-environment jsdom
// Locks the token rules the audit found broken: one shadow role, ink for state, no colour literals,
// and no invented title. Each test names the property it protects.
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

const styleOf = (element: Element | null) => (element?.getAttribute('style') ?? '').replace(/\s+/g, '')

afterEach(() => cleanup())

const SURFACE_CARDS: Array<[string, Record<string, string>]> = [
  ['choice', { kind: 'choice', title: 'Pilih', options: 'Satu|Dua' }],
  ['status', { kind: 'status', title: 'Cek', items: 'Depan:siap|Kontak:gagal' }],
  ['table', { kind: 'table', title: 'Toko', columns: 'Toko|Harga (Rp)', rows: 'A;8.299.000|B;8.450.000' }],
  ['wizard', { kind: 'wizard', title: 'Rilis', steps: 'Satu|Dua' }],
  ['trace', { kind: 'trace', title: 'Kenapa', steps: 'Satu|Dua' }],
  ['compare', { kind: 'compare', title: 'Dua', left: 'Harga: 1|Garansi: 2', right: 'Harga: 3|Garansi: 4', pick: 'left' }],
  ['form', { kind: 'form', title: 'Data', fields: 'Nama|Alamat' }],
  ['chart', { kind: 'chart', title: 'Harian', labels: 'Senin|Selasa', values: '12|4', unit: 'pesanan' }],
  ['interview', { kind: 'interview', title: 'Rencana', groups: 'Untuk siapa?', g1_options: 'Keluarga|Teman' }],
  ['quiz', { kind: 'quiz', title: 'Kuis', questions: 'Berapa?', q1_options: 'Satu|Dua', q1_answer: 'A' }]
]

describe('tokens: a card is the inline widget, so no card floats', () => {
  it.each(SURFACE_CARDS)('%s wears the widget fill and draws no shadow', (_name, attrs) => {
    const { container } = card({ version: '1', id: 'tk', ...attrs })
    const style = styleOf(container.firstElementChild)
    expect(style).toContain('var(--ui-widget-surface-background')
    expect(style).toContain('box-shadow:none')
    expect(style).not.toContain('--portal-shadow-floating')
    expect(style).not.toMatch(/rgba\(0,\s*0,\s*0/)
  })
})

describe('tokens: no card paints a colour literal of its own', () => {
  it.each(SURFACE_CARDS)('%s carries no hex and no accent in its markup', (_name, attrs) => {
    const { container } = card({ version: '1', id: 'tl', ...attrs })
    expect(container.innerHTML).not.toMatch(/#[0-9a-fA-F]{3,8}/)
    expect(container.innerHTML).not.toContain('accent')
  })
})

describe('tokens: the selected stage is ink, not accent', () => {
  it('marks the current flow stage with the ink token', () => {
    const { container } = card({ version: '1', id: 'tf', kind: 'flow', title: 'Alur', nodes: 'Kumpulkan|Olah|Kirim', details: 'a|b|c' })
    const pressed = container.querySelector('[aria-pressed="true"]') as HTMLElement | null
    expect(pressed).not.toBeNull()
    expect(styleOf(pressed)).toContain('var(--ui-text-primary')
    expect(styleOf(pressed)).not.toContain('accent')
  })
})

describe('tokens: a card with no title invents none', () => {
  it('leaves the heading out instead of writing a default name', () => {
    const { container } = card({ version: '1', id: 'tt', kind: 'choice', options: 'Satu|Dua' })
    expect(container.textContent).not.toContain('Aero')
  })
})

describe('tokens: interview and quiz share the one text action', () => {
  it('draws the interview submit as words in full ink, with no fill', () => {
    const { container } = card({ version: '1', id: 'tp1', kind: 'interview', title: 'Rencana', groups: 'Untuk siapa?', g1_options: 'Keluarga|Teman' })
    const css = [...container.querySelectorAll('style')].map((node) => node.textContent ?? '').join('')
    const submit = /\.aero-int button\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(submit).toContain('var(--ui-text-primary')
    expect(submit).toContain('background:none')
    expect(css).not.toContain('var(--portal-composer-cta-fill')
  })

  it('draws the quiz next button as words in full ink, with no fill', () => {
    const { container } = card({ version: '1', id: 'tp2', kind: 'quiz', title: 'Kuis', questions: 'Berapa?', q1_options: 'Satu|Dua', q1_answer: 'A' })
    const css = [...container.querySelectorAll('style')].map((node) => node.textContent ?? '').join('')
    const next = /\.aero-quiz-next\{([^}]*)\}/.exec(css)?.[1] ?? ''
    expect(next).toContain('var(--ui-text-primary')
    expect(next).toContain('background:none')
    expect(next).toContain('border-radius:0')
    expect(next).not.toContain('999')
  })
})
