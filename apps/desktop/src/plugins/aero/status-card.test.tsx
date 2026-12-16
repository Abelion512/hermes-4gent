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

aero.register({
  storage: { get: () => null, set: () => {} },
  register: (contribution: { data: { name: string; render: (props: Directive) => unknown } }) => {
    if (contribution.data.name === 'ui') renderDirective = contribution.data.render
  }
})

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

  it('keeps the fine rows behind one control that names what it opens', () => {
    const { container } = card({ version: '1', id: 's2', kind: 'status', title: 'Cek situs', items: 'Halaman:siap|Form:gagal|Email:siap' })
    const control = [...container.querySelectorAll('button')].find((b) => /siap/.test(b.textContent ?? ''))
    expect(control, 'the fine rows are reachable through a control').toBeTruthy()
    expect(control!.textContent).toContain('lihat 2 yang siap')
  })

  it('wears the theme surface and the token lines', () => {
    const { container } = card({ version: '1', id: 's3', kind: 'status', title: 'Cek situs', items: 'Halaman:siap|Form:gagal' })
    const surface = container.firstElementChild as HTMLElement
    expect(styleOf(surface)).toContain('var(--portal-surface-card-inline')
    expect(styleOf(surface)).toContain('var(--ui-stroke-secondary')
  })
})

describe('status card: it reports what it was told', () => {
  it('says there is nothing to check instead of showing a made-up row', () => {
    const { container } = card({ version: '1', id: 's4', kind: 'status', title: 'Cek situs', items: '' })
    expect(container.textContent).toMatch(/belum ada yang dicek/i)
    expect(rows(container)).toHaveLength(0)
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
