import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createPluginContext } from '@/contrib/plugin'
import { TRANSCRIPT_DIRECTIVE_AREA, type TranscriptDirectiveContribution } from '@/lib/transcript-directives'

import plugin from './plugin'

// The baseline imports only these three names from the SDK.
const { submit } = vi.hoisted(() => ({ submit: vi.fn(() => true) }))

vi.mock('@hermes/plugin-sdk', () => ({
  TRANSCRIPT_DIRECTIVE_AREA: 'transcript.directives',
  haptic: () => undefined,
  host: { composer: { submit } },
}))

const store = new Map<string, string>()
let renderDirective: ((props: unknown) => unknown) | undefined

beforeEach(() => {
  store.clear()

  // These are the baseline card's own tests: the one switch is off, so `::ui`
  // renders the baseline exactly as it did before OpenUI drew the chat.
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => (key === 'hermes.aero.openui' ? '0' : null),
    removeItem: () => undefined,
    setItem: () => undefined
  })

  const ctx = createPluginContext('aero', () => undefined)
  const seen = new Map<string, TranscriptDirectiveContribution>()

  plugin.register({
    ...ctx,
    register: (contribution: { area?: string; data?: TranscriptDirectiveContribution }) => {
      if (contribution.area === TRANSCRIPT_DIRECTIVE_AREA && contribution.data) {
        seen.set(contribution.data.name, contribution.data)
      }

      return () => undefined
    },
    storage: {
      get: (key: string) => store.get(key) ?? null,
      set: (key: string, value: string) => void store.set(key, value),
    },
  } as never)

  renderDirective = seen.get('ui')?.render as ((props: unknown) => unknown) | undefined
})

afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
  submit.mockClear()
})

const mount = (attrs: Record<string, string>) => {
  const { container } = render(
    <>
      {renderDirective?.({
        attrs: { version: '1', id: 'x', ...attrs },
        source: `::ui{kind="${attrs.kind}"}`,
        streaming: false,
        sessionId: 'owner-A',
      }) as never}
    </>
  )

  return container
}

const LONG_ROW = 'Pindahkan semua tabel ke PostgreSQL lalu jalankan uji beban penuh sebelum rilis'

describe('aero card limits', () => {
  it('keeps every word of a row longer than the 60-character authoring target', () => {
    const container = mount({ kind: 'wizard', title: 'Rencana', steps: `Satu|${LONG_ROW}` })
    const next = [...container.querySelectorAll('button')].find(b => b.textContent === 'Lanjut')

    expect(next).toBeTruthy()
    fireEvent.click(next!)

    // The long row is the second step, so it is on screen once the reader is on it, and then every
    // word of it is there: the card shortens a label for its line, never the words it carries.
    expect(container.textContent).toContain(LONG_ROW)
    expect([...container.querySelectorAll('button')].some(b => b.textContent === 'Minta bantuan')).toBe(true)
  })

  it('keeps a table cell longer than 60 characters instead of cutting it', () => {
    const container = mount({
      kind: 'table',
      title: 'Perbandingan',
      columns: 'Aspek|Nilai',
      rows: `Lisensi;${LONG_ROW}`,
    })

    expect(container.textContent).toContain(LONG_ROW)

    const cell = [...container.querySelectorAll('td')].find(td => td.textContent === LONG_ROW)

    expect(cell?.style.whiteSpace).toBe('normal')
    expect(cell?.style.overflowWrap).toBe('anywhere')
  })

  it('still refuses a table with more than five columns', () => {
    const container = mount({
      kind: 'table',
      title: 'Tabel',
      columns: 'A|B|C|D|E|F',
      rows: '1;2;3;4;5;6',
    })

    expect(container.textContent).not.toContain('Tabel')
    expect(container.querySelector('table')).toBeNull()
  })

  it('drops an empty seventh flow node instead of refusing the card', () => {
    const nodes = ['Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', '']
    const container = mount({
      kind: 'flow',
      title: 'Alur',
      nodes: nodes.join('|'),
      details: nodes.map(n => `Rincian ${n || 'kosong'}`).join('|'),
    })

    expect(container.textContent).toContain('Enam')
  })

  it('drops an empty ninth table row instead of refusing the card', () => {
    const rows = ['Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', '']
    const container = mount({
      kind: 'table',
      title: 'Tabel',
      columns: 'Langkah|Catatan',
      rows: rows.map(r => (r ? `${r};ok` : '')).join('|'),
    })

    expect(container.textContent).toContain('Delapan')
  })

  it('keeps the Bantu prompt inside the host 240-character limit', () => {
    const longRow = 'X'.repeat(160)
    const container = mount({ kind: 'wizard', title: 'Y'.repeat(80), steps: `Satu|${longRow}` })
    const bantu = [...container.querySelectorAll('button')].find(b => b.textContent === 'Minta bantuan')

    bantu?.click()

    expect(submit).toHaveBeenCalledTimes(1)

    const prompt = (submit.mock.calls[0] as unknown as [string, string] | undefined)?.[1] ?? ''

    expect(prompt.length).toBeLessThanOrEqual(240)
    expect(prompt.startsWith('Bantu: ')).toBe(true)
  })

  it('keeps the card and drops the nodes past six for a flow', () => {
    const nodes = ['Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh']
    const container = mount({
      kind: 'flow',
      title: 'Alur',
      nodes: nodes.join('|'),
      details: nodes.map(n => `Rincian ${n}`).join('|'),
    })

    expect(container.textContent).toContain('Enam')
    expect(container.textContent).not.toContain('Tujuh')
    expect(container.querySelector('[data-aero-fallback]')).toBeNull()
  })

  it('keeps the card and drops the rows past eight for a table', () => {
    const rows = ['Satu', 'Dua', 'Tiga', 'Empat', 'Lima', 'Enam', 'Tujuh', 'Delapan', 'Sembilan']
    const container = mount({
      kind: 'table',
      title: 'Tabel',
      columns: 'Langkah|Catatan',
      rows: rows.map(r => `${r};ok`).join('|'),
    })

    expect(container.textContent).toContain('Delapan')
    expect(container.textContent).not.toContain('Sembilan')
  })
})
