// @vitest-environment jsdom
import { host } from '@hermes/plugin-sdk'
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import aero from './aero-baseline.mjs'

vi.mock('@hermes/plugin-sdk', () => ({
  TRANSCRIPT_DIRECTIVE_AREA: 'transcript.directives',
  haptic: () => undefined,
  host: { composer: { submit: vi.fn(() => true) } }
}))

const submit = host.composer.submit as unknown as ReturnType<typeof vi.fn>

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
const inputs = (root: HTMLElement) => [...root.querySelectorAll('input[type="text"]')] as HTMLElement[]
const labels = (root: HTMLElement) => [...root.querySelectorAll('label')] as HTMLElement[]

const FIELDS = 'Nama lengkap|Nomor WhatsApp|Alamat kirim'

afterEach(() => cleanup())

describe('form card: every box says what to put in it', () => {
  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 'fm1', kind: 'form', title: 'Data pengiriman', fields: FIELDS })
    expect(styleOf(container.firstElementChild)).toContain('var(--ui-widget-surface-background')
  })

  it('puts one labelled box under every field, in the order given', () => {
    const { container } = card({ version: '1', id: 'fm2', kind: 'form', title: 'Data pengiriman', fields: FIELDS })
    const list = labels(container)
    expect(inputs(container)).toHaveLength(3)
    expect(list.map((label) => (label.textContent ?? '').trim())).toEqual(['Nama lengkap', 'Nomor WhatsApp', 'Alamat kirim'])
    expect(list[0].querySelector('input')).not.toBeNull()
  })

  it('gives every box a comfortable tap height', () => {
    const { container } = card({ version: '1', id: 'fm3', kind: 'form', title: 'Data pengiriman', fields: FIELDS })
    for (const input of inputs(container)) {
      expect(styleOf(input)).toMatch(/min-height: (4[0-9]|[5-9][0-9])px/)
    }
  })

  it('labels the button with what it does', () => {
    const { container } = card({ version: '1', id: 'fm4', kind: 'form', title: 'Data pengiriman', fields: FIELDS, submit: 'Simpan data' })
    expect(container.querySelector('button')?.textContent).toBe('Simpan data')
  })
})

describe('form card: the one action is the filled primary, like the wizard', () => {
  it('draws the submit as the one text action, not as a painted pill', () => {
    const { container } = card({ version: '1', id: 'fm10', kind: 'form', title: 'Data pengiriman', fields: FIELDS, submit: 'Simpan data' })
    const style = styleOf(container.querySelector('button'))
    expect(style).toContain('var(--ui-text-primary')
    expect(style).toContain('border: 0px')
    expect(style).toContain('background: none')
    expect(style).not.toContain('var(--portal-composer-cta-fill')
    expect(style).not.toContain('accent')
  })
})

describe('form card: it sends what was typed, under the right label', () => {
  it('keeps the field order in what it sends', () => {
    submit.mockClear()
    const { container } = card({ version: '1', id: 'fm5', kind: 'form', title: 'Data pengiriman', fields: FIELDS, submit: 'Simpan data' })
    const boxes = inputs(container)
    fireEvent.change(boxes[0], { target: { value: 'Ihsan' } })
    fireEvent.change(boxes[2], { target: { value: 'Jl. Darmo 12' } })
    fireEvent.click(container.querySelector('button') as HTMLElement)
    expect(submit).toHaveBeenCalledTimes(1)
    const [sessionId, prompt] = submit.mock.calls[0] as [string, string]
    expect(sessionId).toBe('owner-A')
    expect(prompt).toContain('Nama lengkap=Ihsan')
    expect(prompt).toContain('Alamat kirim=Jl. Darmo 12')
    expect(prompt.indexOf('Nama lengkap')).toBeLessThan(prompt.indexOf('Nomor WhatsApp'))
    expect(prompt.indexOf('Nomor WhatsApp')).toBeLessThan(prompt.indexOf('Alamat kirim'))
    expect(prompt).not.toContain('undefined')
  })

  it('drops a blank field instead of drawing an unlabelled box', () => {
    const { container } = card({ version: '1', id: 'fm6', kind: 'form', title: 'Data pengiriman', fields: 'Nama lengkap||Alamat kirim' })
    expect(inputs(container)).toHaveLength(2)
    expect(labels(container).map((label) => (label.textContent ?? '').trim())).toEqual(['Nama lengkap', 'Alamat kirim'])
  })

  it('marks a field name it had to shorten instead of cutting it quietly', () => {
    const long = 'Catatan tambahan ' + 'yang sangat rinci '.repeat(20)
    const { container } = card({ version: '1', id: 'fm7', kind: 'form', title: 'Data pengiriman', fields: long })
    const shown = (labels(container)[0]?.textContent ?? '').trim()
    expect(shown).toContain('\u2026')
    expect(shown.length).toBeLessThan(long.length)
  })

  it('keeps quotes, ampersands, angle brackets and emoji as text', () => {
    const label = 'Nama "panggilan" & <b>alias</b> \u{1F4DD}'
    const { container } = card({ version: '1', id: 'fm8', kind: 'form', title: 'Data pengiriman', fields: label })
    expect(container.textContent).toContain(label)
    expect(container.querySelector('b')).toBeNull()
  })

  it('draws no card at all when there is nothing to fill in', () => {
    const { container } = card({ version: '1', id: 'fm9', kind: 'form', title: 'Data pengiriman', fields: '' })
    expect(container.firstElementChild).toBeNull()
  })
})
