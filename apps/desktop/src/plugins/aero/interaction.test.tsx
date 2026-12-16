import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import aero from './aero-baseline.mjs'

// The baseline imports only these three names from the SDK. Mocking them keeps
// the suite off the desktop's whole module graph.
const { submit } = vi.hoisted(() => ({ submit: vi.fn(() => true) }))

vi.mock('@hermes/plugin-sdk', () => ({
  TRANSCRIPT_DIRECTIVE_AREA: 'transcript.directives',
  haptic: () => undefined,
  host: { composer: { submit } },
}))

/**
 * Ported from the Stellarium plugin's interaction suite: the card controls are
 * not decoration, they act on the transcript that owns them. A `Bantu` click
 * submits to the card's own session through the host composer, never to
 * whichever chat happens to be focused, and the wizard's own progress stays
 * local.
 */
const store = new Map<string, string>()
let renderDirective: ((props: unknown) => unknown) | undefined

beforeEach(() => {
  store.clear()

  const ctx = new Proxy(
    {
      register: (contribution: { data?: { name?: string; render?: (props: unknown) => unknown } }) => {
        if (contribution?.data?.name === 'ui') {
          renderDirective = contribution.data.render
        }

        return () => undefined
      },
      storage: {
        get: (key: string) => store.get(key) ?? null,
        set: (key: string, value: string) => void store.set(key, value),
      },
    },
    { get: (target, key) => (key in target ? Reflect.get(target, key) : () => () => undefined) }
  )

  aero.register(ctx as never)
})

afterEach(() => {
  cleanup()
  submit.mockClear()
})

const mount = (attrs: Record<string, string>, sessionId: string | null = 'owner-chat') => {
  const { container } = render(
    <>
      {renderDirective?.({
        attrs: { version: '1', ...attrs },
        source: 'test',
        streaming: false,
        sessionId,
      }) as never}
    </>
  )

  return container
}

describe('aero card interaction', () => {
  it('renders the wizard step as DOM, not as directive source', () => {
    const container = mount({ id: 'w', kind: 'wizard', title: 'Task', steps: 'First|Second' })

    // One question per turn: the card shows where the reader is, and the step it is asking about.
    expect(container.textContent).toContain('First')
    expect(container.textContent).toContain('Pertanyaan 1 dari 2')
    expect(container.textContent).not.toContain('::ui')
  })

  it('routes a help click to the card owner, not the focused session', () => {
    const container = mount({ id: 'w', kind: 'wizard', title: 'Task', steps: 'First|Second' })
    const help = [...container.querySelectorAll('button')].find(b => b.textContent === 'Minta bantuan')

    expect(help).toBeTruthy()
    fireEvent.click(help!)

    expect(submit).toHaveBeenCalledWith('owner-chat', 'Bantu: Task - First')
  })

  it('keeps the wizard progress local when Lanjut advances a step', () => {
    const container = mount({ id: 'w', kind: 'wizard', title: 'Task', steps: 'First|Second' })
    const next = [...container.querySelectorAll('button')].find(b => b.textContent === 'Lanjut')

    expect(next).toBeTruthy()
    fireEvent.click(next!)

    // The label and the bar move together, on the same metric.
    expect(container.textContent).toContain('Pertanyaan 2 dari 2')
  })
})
