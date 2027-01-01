// @vitest-environment jsdom
/**
 * A card whose drawing chunk failed once tries again, and says why when it gives up.
 *
 * `visual-message.test.tsx` went red on a loaded CI machine with `data-openui="unavailable"` and an
 * EMPTY `data-openui-error`: the dynamic import behind `loadGalleryParts` never finished, the card
 * stayed a fallback for the life of the mount, and nothing retried it. These tests hold the two
 * promises that came out of it: a failed load is fetched once more, and a load that fails twice
 * leaves a reason in the DOM that a reader can act on.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { OpenUiChatSurface } from './openui-chat-surface'

/** How the chunk behaves: `failCount` of the first loads reject, the rest resolve. */
const load = vi.hoisted(() => ({ calls: 0, failCount: 0 }))

vi.mock('@hermes/plugin-sdk', () => ({ host: { composer: { submit: vi.fn(() => true) } } }))

vi.mock('./intelligent-ui-surface', async () => {
  const React = await import('react')

  return {
    loadGalleryParts: () => {
      load.calls += 1

      if (load.calls <= load.failCount) {
        return Promise.reject(new Error('the chunk did not arrive'))
      }

      return Promise.resolve({
        Renderer: (props: { response?: string }) => React.createElement('div', { 'data-stub': 'drawn' }, props.response),
        ThemeProvider: (props: { children?: unknown }) => React.createElement('div', null, props.children as never),
        library: {},
        onAction: () => undefined,
        theme: {}
      })
    }
  }
})

const draw = () =>
  render(
    <OpenUiChatSurface
      fallback={<span>fallback text</span>}
      kind="message-assistant"
      lang={'root = Col([Text("halo")])'}
      sessionId={null}
    />
  )

afterEach(() => {
  cleanup()
  load.calls = 0
  load.failCount = 0
})

describe('a card whose drawing chunk fails to load', () => {
  it('fetches it again, and draws the library instead of the fallback', async () => {
    load.failCount = 1

    draw()

    await waitFor(() => {
      expect(document.querySelector('[data-stub="drawn"]')).not.toBeNull()
    })
    expect(load.calls).toBe(2)
    expect(screen.queryByText('fallback text')).toBeNull()
  })

  it('gives up after the second failure and leaves a reason a reader can act on', async () => {
    load.failCount = 2

    draw()

    await waitFor(() => {
      expect(document.querySelector('[data-openui="unavailable"]')).not.toBeNull()
    })

    const card = document.querySelector('[data-openui="unavailable"]') as HTMLElement

    expect(load.calls).toBe(2)
    expect(card.getAttribute('data-openui-error')).toContain('the chunk did not arrive')
    expect(screen.getByText('fallback text')).toBeTruthy()
  })
})
