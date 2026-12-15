import { cleanup, render } from '@testing-library/react'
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

    expect(container.textContent).toContain(LONG_ROW)
    expect([...container.querySelectorAll('button')].some(b => b.textContent === 'Bantu')).toBe(true)
  })

  it('keeps a table cell longer than 60 characters instead of cutting it', () => {
    const container = mount({
      kind: 'table',
      title: 'Perbandingan',
      columns: 'Aspek|Nilai',
      rows: `Lisensi;${LONG_ROW}`,
    })

    expect(container.textContent).toContain(LONG_ROW)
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
