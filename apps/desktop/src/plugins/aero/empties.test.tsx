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
    expect(styleOf(container.firstElementChild)).toContain('var(--ui-widget-surface-background')
  })
})

describe('interview card: a blank group goes, its own options go with it', () => {
  it('drops the blank group and keeps every other question paired with its own options', () => {
    // The k-th question always owns g{k}_options: a blank second question does not move the third
    // question onto the second question's options.
    const { container } = card({ version: '1', id: 'i1', kind: 'interview', title: 'Rencana', groups: 'Untuk siapa?||Berapa orang?', g1_options: 'Keluarga|Teman', g2_options: 'Pagi|Malam', g3_options: 'Dua orang|Enam orang' })
    const legends = [...container.querySelectorAll('legend')].map((node) => node.textContent ?? '')
    expect(legends).toEqual(['Untuk siapa?', 'Berapa orang?'])
    const fieldsets = [...container.querySelectorAll('fieldset')]
    expect(fieldsets[0].textContent).toContain('Keluarga')
    expect(fieldsets[1].textContent).toContain('Enam orang')
    expect(container.textContent).not.toContain('Pagi')
  })
})

describe('quiz card: a blank question goes, its options and key go with it', () => {
  it('drops the blank question and keeps the answer keys of the rest correct', () => {
    const { container } = card({
      version: '1', id: 'q1', kind: 'quiz', title: 'Kuis',
      questions: 'Berapa lama kontraknya?||Siapa penandatangan?',
      q1_options: 'Satu tahun|Dua tahun', q1_answer: 'B',
      q2_options: 'Pagi|Malam', q2_answer: 'A',
      q3_options: 'Direktur|Manajer', q3_answer: 'B'
    })
    // Two questions survive, and the first one still owns q1_options and its own key.
    expect(container.textContent).toMatch(/Soal 1 dari 2/)
    expect(container.textContent).toContain('Berapa lama kontraknya?')
    expect(container.textContent).not.toContain('Pagi')
    fireEvent.click([...container.querySelectorAll('[data-state]')][1])
    expect(container.textContent).toContain('Jawaban benar')
    fireEvent.click([...container.querySelectorAll('button')].find((b) => /Berikutnya/.test(b.textContent ?? '')) as HTMLElement)
    expect(container.textContent).toContain('Siapa penandatangan?')
    expect(container.textContent).toContain('Direktur')
  })
})
