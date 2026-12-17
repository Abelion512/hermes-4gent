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

const styleOf = (element: Element | null) => (element?.getAttribute('style') ?? '').replace(/\s+/g, ' ')
const rows = (root: HTMLElement) => [...root.querySelectorAll('div[data-tone]')] as HTMLElement[]

afterEach(() => cleanup())

describe('status card: the count leads, the trouble is listed', () => {
  it('says how many are not ready before anything else', () => {
    const { container } = card({ version: '1', id: 's1', kind: 'status', title: 'Cek situs', items: 'Halaman:siap|Form:gagal|Bayar:belum dicek|Email:siap' })
    expect(container.textContent).toContain('2 dari 4 belum beres')
  })

  // The fold is the user's 19:53 decision: two rows that need attention in front, the rest behind one
  // control, so one glance is enough. Order applies inside each group, not across the fold.
  it('names how many fine rows the fold holds', () => {
    const { container } = card({ version: '1', id: 's2', kind: 'status', title: 'Cek situs', items: 'Halaman:siap|Form:gagal|Email:siap' })
    const control = [...container.querySelectorAll('button')].find((b) => /siap/.test(b.textContent ?? ''))
    expect(control, 'the fine rows are reachable through a control').toBeTruthy()
    expect(control!.textContent).toContain('lihat 2 yang siap')
  })

  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 's3', kind: 'status', title: 'Cek situs', items: 'Halaman:siap|Form:gagal' })
    const surface = container.firstElementChild as HTMLElement
    expect(styleOf(surface)).toContain('var(--ui-widget-surface-background')
    // The card itself draws no line: a border belongs to a table's own structure, not to a card.
    expect(styleOf(surface)).not.toContain('var(--ui-stroke-secondary')
    expect(styleOf(surface)).toContain('border: 0px')
  })
})

describe('status card: it reports what it was told', () => {
  // The "Belum ada yang dicek" line is gone: an empty status answer draws no card at all.
  it('draws no card at all when there is nothing to check', () => {
    const { container } = card({ version: '1', id: 's0', kind: 'status', title: 'Cek situs', items: '' })
    expect(container.firstElementChild).toBeNull()
  })

  it('keeps the order the answer sent', () => {
    const { container } = card({ version: '1', id: 's5', kind: 'status', title: 'Cek situs', items: 'Zebra:gagal|Apel:belum dicek|Mangga:gagal' })
    const shown = rows(container).map((row) => row.textContent ?? '')
    expect(shown[0]).toContain('Zebra')
    expect(shown[1]).toContain('Apel')
    expect(shown[2]).toContain('Mangga')
  })

  it('drops a blank entry instead of losing the whole card', () => {
    const { container } = card({ version: '1', id: 's6', kind: 'status', title: 'Cek situs', items: 'Halaman:siap||Form:gagal' })
    expect(container.textContent).toContain('Form')
    expect(container.textContent).toContain('1 dari 2 belum beres')
  })

  it('keeps a label that itself contains a colon, and reads the state from the end', () => {
    const { container } = card({ version: '1', id: 's7', kind: 'status', title: 'Cek harga', items: 'Harga: Rp8.299.000:gagal' })
    expect(container.textContent).toContain('Harga: Rp8.299.000')
    expect(container.textContent).toContain('gagal')
    expect(container.textContent).not.toContain('Rp8.299.000:gagal')
  })

  it('marks a label that has to be shortened', () => {
    const long = 'Pemeriksaan halaman formulir kontak beserta semua kolom wajib dan pesan galat yang muncul ketika kolom itu dikosongkan oleh pengunjung'
    const { container } = card({ version: '1', id: 's8', kind: 'status', title: 'Cek situs', items: `${long}:gagal` })
    const shown = container.textContent ?? ''
    expect(shown.includes(long) || (shown.includes(long.slice(0, 30)) && shown.includes('\u2026'))).toBe(true)
  })
})

describe('status card: order holds inside each group', () => {
  it('lists the rows that need attention first, in the order they were sent', () => {
    const { container } = card({ version: '1', id: 'st9', kind: 'status', title: 'Cek rilis', items: 'Depan:siap|Form kontak:gagal|Bayar:siap|Email konfirmasi:belum dicek' })
    const visible = [...container.querySelectorAll('[data-tone]')].filter((node) => node.tagName !== 'BUTTON').map((node) => (node.textContent ?? '').trim())
    expect(visible[0]).toContain('Form kontak')
    expect(visible[1]).toContain('Email konfirmasi')
    expect(visible.join(' ')).not.toContain('Depan')
  })

  it('shows the fine rows in the order they were sent once the fold is open', () => {
    const { container } = card({ version: '1', id: 'st10', kind: 'status', title: 'Cek rilis', items: 'Depan:siap|Form kontak:gagal|Bayar:siap|Email konfirmasi:siap' })
    const control = [...container.querySelectorAll('button')].find((b) => /lihat 3 yang siap/.test(b.textContent ?? ''))
    expect(control).toBeTruthy()
    fireEvent.click(control as HTMLElement)
    const labels = [...container.querySelectorAll('[data-tone]')].filter((node) => node.tagName !== 'BUTTON').map((node) => (node.textContent ?? '').trim())
    const seen = labels.join(' ')
    expect(seen.indexOf('Depan')).toBeLessThan(seen.indexOf('Bayar'))
    expect(seen.indexOf('Bayar')).toBeLessThan(seen.indexOf('Email konfirmasi'))
  })
})

describe('status card: a number is never guessed at', () => {
  it('keeps a count with no separator exactly as sent', () => {
    const { container } = card({ version: '1', id: 'st11', kind: 'status', title: 'Cek', items: 'Sisa stok:1200|Kiriman:gagal' })
    expect(container.textContent).toContain('1200')
    expect(container.textContent).not.toContain('1.200')
  })

  it('does not turn a word into a number', () => {
    const { container } = card({ version: '1', id: 'st12', kind: 'status', title: 'Cek', items: 'Harga:gratis|Kiriman:gagal' })
    expect(container.textContent).toContain('gratis')
    expect(container.textContent).not.toContain('0')
  })
})
