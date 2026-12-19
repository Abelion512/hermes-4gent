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

const mount = (attrs: Record<string, string>, streaming = false) => {
  const { container } = render(
    <>
      {renderDirective?.({
        attrs: { version: '1', id: 'x', ...attrs },
        source: `::ui{kind="${attrs.kind}"}`,
        streaming,
        sessionId: 'owner-A',
      }) as never}
    </>
  )

  return container
}

describe('aero wizard fallback', () => {
  it('renders a card when the wizard has two or more steps', () => {
    const container = mount({ kind: 'wizard', title: 'Rencana', steps: 'Satu|Dua' })

    expect([...container.querySelectorAll('button')].some(b => b.textContent === 'Minta bantuan')).toBe(true)
  })

  it('renders prose, not a card frame, when the wizard has one step', () => {
    const container = mount({ kind: 'wizard', title: 'Rencana', steps: 'Satu' })

    expect([...container.querySelectorAll('button')].some(b => b.textContent === 'Minta bantuan')).toBe(false)
    expect(container.textContent).toContain('Satu')
    expect(container.textContent).not.toContain('::ui')
  })

  it('renders the title as prose when the wizard has no steps at all', () => {
    const container = mount({ kind: 'wizard', title: 'Rencana tanpa langkah' })

    expect(container.querySelector('[data-aero-fallback="wizard"]')).toBeTruthy()
    expect(container.textContent).toContain('Rencana tanpa langkah')
    expect(container.textContent).not.toContain('::ui')
  })

  it('renders nothing, and never the directive syntax, when the wizard has no words', () => {
    const container = mount({ kind: 'wizard' })

    expect(container.textContent).toBe('')
  })

  it('leaves the streaming state to the baseline', () => {
    const container = mount({ kind: 'wizard', title: 'Rencana', steps: 'Satu' }, true)

    expect(container.textContent).toContain('Menyiapkan kartu')
    expect(container.querySelector('[data-aero-fallback="wizard"]')).toBeNull()
  })

  it('mirrors the baseline kind trim and the items fallback', () => {
    const spaced = mount({ kind: ' wizard ', title: 'Rencana', steps: 'Satu' })
    const items = mount({ kind: 'wizard', title: 'Rencana', items: 'Satu|Dua' })

    expect(spaced.querySelector('[data-aero-fallback="wizard"]')).toBeTruthy()
    expect([...items.querySelectorAll('button')].some(b => b.textContent === 'Minta bantuan')).toBe(true)
  })

  it('treats an absent kind as a wizard, as the baseline does', () => {
    const container = mount({ title: 'Rencana', steps: 'Satu' })

    expect(container.querySelector('[data-aero-fallback="wizard"]')).toBeTruthy()
  })

  it('leaves other kinds alone', () => {
    const container = mount({ kind: 'status', title: 'Gate', items: 'Tes:lulus' })

    // A status card is the plugin's own renderer, never the wizard fallback. The row that is fine is
    // summarised behind the control that names it, and its words are one click away.
    expect(container.querySelector('[data-aero-fallback]')).toBeNull()
    expect(container.textContent).toContain('Semua 1 beres')
    expect(container.textContent).not.toContain('lulus')

    const more = [...container.querySelectorAll('button')].find(b => b.textContent === 'lihat 1 yang siap')

    expect(more).toBeTruthy()
    fireEvent.click(more!)

    expect(container.textContent).toContain('Tes')
    expect(container.textContent).toContain('lulus')
  })
})
