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

const styleOf = (element: Element | null) => (element?.getAttribute('style') ?? '').replace(/\s+/g, '')

const GROUPS = 'Untuk siapa acaranya?|Berapa orang?'
const G1 = 'Keluarga::anak ikut|Teman kantor|Sendiri'
const G2 = 'Dua orang|Enam orang|Sepuluh orang'

afterEach(() => cleanup())

describe('interview card: the questions are readable at a glance', () => {
  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 'iv1', kind: 'interview', title: 'Rencana makan malam', groups: GROUPS, g1_options: G1, g2_options: G2 })
    expect(styleOf(container.firstElementChild)).toContain('var(--ui-widget-surface-background')
  })

  it('keeps the group order and every option under its own question', () => {
    const { container } = card({ version: '1', id: 'iv2', kind: 'interview', title: 'Rencana makan malam', groups: GROUPS, g1_options: G1, g2_options: G2 })
    const legends = [...container.querySelectorAll('legend')].map((node) => node.textContent ?? '')
    expect(legends).toEqual(['Untuk siapa acaranya?', 'Berapa orang?'])
    expect(container.textContent).toContain('Keluarga')
    expect(container.textContent).toContain('Sepuluh orang')
  })

  it('splits an option into its title and its explanation', () => {
    const { container } = card({ version: '1', id: 'iv3', kind: 'interview', title: 'Rencana makan malam', groups: GROUPS, g1_options: G1, g2_options: G2 })
    expect(container.textContent).toContain('Keluarga')
    expect(container.textContent).toContain('anak ikut')
  })
})

describe('interview card: it keeps the words it was given', () => {
  it('marks an option it had to shorten instead of refusing the card', () => {
    const long = 'Keluarga besar ' + 'yang sangat ramai '.repeat(10)
    const { container } = card({ version: '1', id: 'iv4', kind: 'interview', title: 'Rencana makan malam', groups: 'Untuk siapa?', g1_options: `${long}|Teman kantor` })
    expect(container.textContent).toContain('\u2026')
    expect(container.textContent).not.toMatch(/tidak valid/i)
  })

  it('keeps quotes, ampersands, angle brackets and emoji as text', () => {
    const label = 'Keluarga "A" & <b>B</b> \u{1F37D}'
    const { container } = card({ version: '1', id: 'iv5', kind: 'interview', title: 'Rencana makan malam', groups: 'Untuk siapa?', g1_options: `${label}|Teman kantor` })
    expect(container.textContent).toContain(label)
    expect(container.querySelector('b')).toBeNull()
  })

  it('paints no colour of its own: no hardcoded ink and no accent', () => {
    const { container } = card({ version: '1', id: 'iv6', kind: 'interview', title: 'Rencana makan malam', groups: GROUPS, g1_options: G1, g2_options: G2 })
    const css = [...container.querySelectorAll('style')].map((node) => node.textContent ?? '').join('')
    expect(css).not.toMatch(/#111|accent-color/)
    expect(container.innerHTML).not.toContain('accent')
  })

  it('draws no card at all when there is nothing to ask', () => {
    const { container } = card({ version: '1', id: 'iv7', kind: 'interview', title: 'Rencana makan malam', groups: '' })
    expect(container.firstElementChild).toBeNull()
  })
})
