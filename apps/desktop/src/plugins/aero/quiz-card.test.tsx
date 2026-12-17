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

const styleOf = (element: Element | null) => (element?.getAttribute('style') ?? '').replace(/\s+/g, '')

const QUIZ = {
  version: '1',
  id: 'qz1',
  kind: 'quiz',
  title: 'Kuis singkat soal kontrak',
  questions: 'Berapa lama masa berlaku kontrak?|Siapa yang menandatangani?',
  q1_options: 'Satu tahun|Dua tahun|Tiga tahun',
  q1_answer: 'B',
  q1_explain: 'Pasal 3 menyebut dua tahun sejak tanggal tanda tangan.',
  q2_options: 'Direktur|Manajer|Staf',
  q2_answer: 'A'
}

afterEach(() => cleanup())

describe('quiz card: one question at a time, readable at a glance', () => {
  it('wears the theme surface and the token lines', () => {
    const { container } = card(QUIZ)
    expect(styleOf(container.firstElementChild)).toContain('var(--ui-widget-surface-background')
  })

  it('shows the question with lettered options in the order given', () => {
    const { container } = card(QUIZ)
    expect(container.textContent).toContain('Berapa lama masa berlaku kontrak?')
    const options = [...container.querySelectorAll('[data-state]')].map((node) => node.textContent ?? '')
    expect(options[0]).toContain('A')
    expect(options[0]).toContain('Satu tahun')
    expect(options[2]).toContain('Tiga tahun')
  })

  it('counts where he is, without a bare percentage', () => {
    const { container } = card(QUIZ)
    expect(container.textContent).toMatch(/Soal 1 dari 2/)
  })
})

describe('quiz card: the answer and the reason are in words', () => {
  it('marks the right answer and shows the explanation after a pick', () => {
    const { container } = card(QUIZ)
    fireEvent.click([...container.querySelectorAll('[data-state]')][1])
    expect(container.textContent).toContain('Jawaban benar')
    expect(container.textContent).toContain('Pasal 3 menyebut dua tahun')
  })

  it('marks a wrong pick as his pick, not as the answer', () => {
    const { container } = card(QUIZ)
    fireEvent.click([...container.querySelectorAll('[data-state]')][0])
    expect(container.textContent).toContain('Pilihanmu')
    expect(container.textContent).toContain('Jawaban benar')
  })

  it('marks a question it had to shorten instead of refusing the card', () => {
    const long = 'Berapa lama ' + 'masa berlaku kontrak ini '.repeat(10)
    const { container } = card({ ...QUIZ, questions: long, q1_answer: 'A', q2_options: 'Direktur|Manajer', q2_answer: 'A' })
    expect(container.textContent).toContain('\u2026')
    expect(container.textContent).not.toMatch(/tidak valid/i)
  })

  it('keeps quotes, ampersands, angle brackets and emoji as text', () => {
    const label = 'Siapa "pihak" & <b>kedua</b> \u{1F4DD}'
    const { container } = card({ ...QUIZ, q1_options: `${label}|Dua tahun|Tiga tahun` })
    expect(container.textContent).toContain(label)
    expect(container.querySelector('b')).toBeNull()
  })

  it('draws no card at all when there is nothing to ask', () => {
    const { container } = card({ version: '1', id: 'qz9', kind: 'quiz', title: 'Kuis singkat', questions: '' })
    expect(container.firstElementChild).toBeNull()
  })
})
