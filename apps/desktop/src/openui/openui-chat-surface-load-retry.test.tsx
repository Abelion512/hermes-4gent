// @vitest-environment jsdom
/**
 * A card whose drawing chunk failed, or never arrived, tries again — and says why when it gives up.
 *
 * `visual-message.test.tsx` went red on a loaded CI machine with `data-openui="unavailable"` and an
 * EMPTY `data-openui-error`: the import behind `loadGalleryParts` never settled, so nothing rejected
 * and nothing retried, and the card stayed a fallback for the life of the mount. These tests hold
 * the three promises that came out of it: a rejected load is fetched again, a load that never
 * settles is abandoned on its deadline and fetched again, and a load that fails twice leaves a
 * reason in the DOM a reader can act on.
 */
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { OpenUiChatSurface } from './openui-chat-surface'

/**
 * How the chunk behaves, per call: `failCount` calls reject, then `hangCount` calls never settle,
 * then it resolves. `resets` counts the cache drops the card asked for.
 */
const load = vi.hoisted(() => ({ calls: 0, failCount: 0, hangCount: 0, resets: 0 }))

/** What the stubbed renderer reports through `onError`, or null to report nothing. */
const stub = vi.hoisted(() => ({ report: null as Array<{ message?: string }> | null }))

vi.mock('@hermes/plugin-sdk', () => ({ host: { composer: { submit: vi.fn(() => true) } } }))

vi.mock('./intelligent-ui-surface', async () => {
  const React = await import('react')

  const parts = {
    Renderer: (props: { onError?: (reported: Array<{ message?: string }>) => void; response?: string }) => {
      // Reported once per mount: `onError` is a new function on every render, so an effect that
      // fired on each of them would report, re-render, and report again.
      const reported = React.useRef(false)

      React.useEffect(() => {
        if (stub.report && !reported.current) {
          reported.current = true
          props.onError?.(stub.report)
        }
      }, [props])

      return React.createElement('div', { 'data-stub': 'drawn' }, props.response)
    },
    ThemeProvider: (props: { children?: unknown }) => React.createElement('div', null, props.children as never),
    library: {},
    onAction: () => undefined,
    theme: {}
  }

  return {
    loadGalleryParts: () => {
      load.calls += 1

      if (load.calls <= load.failCount) {
        return Promise.reject(new Error('the chunk did not arrive'))
      }

      if (load.calls <= load.failCount + load.hangCount) {
        // The shape of the real failure: an import that neither resolves nor rejects.
        return new Promise(() => undefined)
      }

      return Promise.resolve(parts)
    },
    resetGalleryParts: () => {
      load.resets += 1
    }
  }
})

const draw = () => {
  const view = render(
    <OpenUiChatSurface
      fallback={<span>fallback text</span>}
      kind="message-assistant"
      lang={'root = Col([Text("halo")])'}
      loadTimeoutMs={20}
      sessionId={null}
    />
  )

  return view.container
}

afterEach(() => {
  cleanup()
  load.calls = 0
  load.failCount = 0
  load.hangCount = 0
  load.resets = 0
  stub.report = null
})

describe('a card whose drawing chunk fails to load', () => {
  it('fetches it again, and draws the library instead of the fallback', async () => {
    load.failCount = 1

    const container = draw()

    await waitFor(() => {
      expect(container.querySelector('[data-stub="drawn"]')).not.toBeNull()
    })
    expect(load.calls).toBe(2)
    expect(screen.queryByText('fallback text')).toBeNull()
  })

  it('gives up after the second failure and leaves a reason a reader can act on', async () => {
    load.failCount = 2

    const container = draw()

    await waitFor(() => {
      expect(container.querySelector('[data-openui="unavailable"]')).not.toBeNull()
    })

    const card = container.querySelector('[data-openui="unavailable"]') as HTMLElement

    expect(load.calls).toBe(2)
    expect(card.getAttribute('data-openui-error')).toContain('the chunk did not arrive')
    expect(screen.getByText('fallback text')).toBeTruthy()
  })
})

describe('a card whose drawing chunk never arrives', () => {
  it('abandons the hung import, drops the cache and draws on the second attempt', async () => {
    load.hangCount = 1

    const container = draw()

    await waitFor(() => {
      expect(container.querySelector('[data-stub="drawn"]')).not.toBeNull()
    })
    expect(load.calls).toBe(2)
    // The cache has to be dropped on this path too: the hung promise is what every later card would
    // otherwise wait on.
    expect(load.resets).toBe(1)
    expect(screen.queryByText('fallback text')).toBeNull()
  })

  it('stops waiting after the retry and says the load ran out of time', async () => {
    load.hangCount = 2

    const container = draw()

    await waitFor(() => {
      expect(container.querySelector('[data-openui="unavailable"]')).not.toBeNull()
    })

    const card = container.querySelector('[data-openui="unavailable"]') as HTMLElement

    expect(load.calls).toBe(2)
    expect(card.getAttribute('data-openui-error')).toContain('did not load within')
    expect(screen.getByText('fallback text')).toBeTruthy()
  })
})

describe('a card the library says nothing about', () => {
  it('keeps drawing when the report is empty', async () => {
    // The library calls `onError` with an empty list while it settles. Treating that as a refusal
    // turned a card that was still drawing into a fallback whose reason was the empty string.
    stub.report = []

    const container = draw()

    await waitFor(() => {
      expect(container.querySelector('[data-stub="drawn"]')).not.toBeNull()
    })
    expect(container.querySelector('[data-openui="unavailable"]')).toBeNull()
    expect(container.querySelector('[data-openui="rejected"]')).toBeNull()
  })

  it('keeps drawing when the report carries only an empty message', async () => {
    stub.report = [{ message: '   ' }]

    const container = draw()

    await waitFor(() => {
      expect(container.querySelector('[data-stub="drawn"]')).not.toBeNull()
    })
    expect(container.querySelector('[data-openui="rejected"]')).toBeNull()
  })
})

describe('a card the library refuses', () => {
  it('says rejected, not unavailable, and keeps the reason', async () => {
    // The library names the refused component in quotes, and the surface can only drop the
    // statement that names it: a report about a component this program does not contain is
    // deliberately ignored, so the report names one it really has.
    stub.report = [{ message: 'unknown component "Text" at line 1' }]

    const container = draw()

    await waitFor(() => {
      expect(container.querySelector('[data-openui="rejected"]')).not.toBeNull()
    })

    const card = container.querySelector('[data-openui="rejected"]') as HTMLElement

    expect(card.getAttribute('data-openui-error')).toContain('unknown component "Text"')
    expect(container.querySelector('[data-openui="unavailable"]')).toBeNull()
    expect(screen.getByText('fallback text')).toBeTruthy()
  })
})
