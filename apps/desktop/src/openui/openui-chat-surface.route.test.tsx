// @vitest-environment jsdom
/**
 * The card surface both paths share (`OpenUiChatSurface`): a `::ui` card, and
 * every message the Visual transcript draws through the library.
 *
 * Two things matter more than the drawing: an action inside the card is
 * addressed to the chat that owns it, and a refusal is said on screen instead of
 * swallowed. Nothing else in the suite covers that route.
 */
import { cleanup, fireEvent, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { OpenUiChatSurface } from './openui-chat-surface'

const host = vi.hoisted(() => ({ submit: vi.fn<(sessionId: null | string, text: string) => boolean>(() => true) }))

vi.mock('@hermes/plugin-sdk', () => ({ host: { composer: { submit: host.submit } } }))

vi.mock('@openuidev/react-lang', async () => {
  const { createElement, useEffect } = await import('react')

  return {
    Renderer: (props: {
      onAction?: (event: { humanFriendlyMessage?: string; params?: Record<string, unknown>; type: string }) => void
      onError?: (errors: Array<{ message: string }>) => void
      response?: string
    }) => {
      const { onAction, onError, response } = props

      useEffect(() => {
        if (response?.includes('REJECT')) {
          onError?.([{ message: 'unknown component "REJECT" at line 1' }])
        }
      }, [onError, response])

      return createElement(
        'div',
        { 'data-openui-stub': String(response ?? '') },
        createElement(
          'button',
          {
            'data-stub-action': '',
            onClick: () =>
              onAction?.({
                humanFriendlyMessage: 'Pilihan: Espresso',
                params: { message: 'Pilihan: Espresso' },
                type: 'continue_conversation'
              }),
            type: 'button'
          },
          'kirim'
        )
      )
    },
    defineAction: () => ({}),
    defineComponent: () => ({}),
    reactive: (value: unknown) => value,
    tagSchemaId: () => ({})
  }
})

vi.mock('@openuidev/intelligent-ui-library', async () => {
  const { createElement } = await import('react')

  return {
    ThemeProvider: (props: { children?: unknown }) => createElement('div', null, props.children as never),
    library: { extend: () => ({}) }
  }
})

const LANG = 'root = Card([head, opts])'

const surface = (props: { lang?: string; sessionId: null | string }) => (
  <OpenUiChatSurface
    fallback={<p data-fallback="">kata-kata asli</p>}
    kind="message-assistant"
    lang={props.lang ?? LANG}
    sessionId={props.sessionId}
  />
)

afterEach(() => {
  cleanup()
  host.submit.mockReset()
  host.submit.mockReturnValue(true)
})

describe('OpenUiChatSurface / where an action goes', () => {
  it('[N9] picking an option sends the pick to the chat that owns the card', async () => {
    const { container } = render(surface({ sessionId: 'chat-1' }))

    await waitFor(() => expect(container.querySelector('[data-stub-action]')).not.toBeNull())
    fireEvent.click(container.querySelector('[data-stub-action]')!)

    expect(host.submit).toHaveBeenCalledWith('chat-1', 'Pilihan: Espresso')
  })

  it('[N10] the answer goes to the owning session, not to whichever chat is active', async () => {
    const { container } = render(surface({ sessionId: 'chat-42' }))

    await waitFor(() => expect(container.querySelector('[data-stub-action]')).not.toBeNull())
    fireEvent.click(container.querySelector('[data-stub-action]')!)

    expect(host.submit).toHaveBeenCalledTimes(1)
    expect(host.submit.mock.calls[0][0]).toBe('chat-42')
  })

  it('[N11] a refused answer says so on screen instead of vanishing', async () => {
    host.submit.mockReturnValue(false)

    const { container } = render(surface({ sessionId: 'chat-1' }))

    await waitFor(() => expect(container.querySelector('[data-stub-action]')).not.toBeNull())
    fireEvent.click(container.querySelector('[data-stub-action]')!)

    await waitFor(() => expect(container.querySelector('[data-openui="refused"]')).not.toBeNull())
    expect(container.textContent).toContain('Jawaban tidak terkirim')
  })
})

describe('OpenUiChatSurface / a program the library will not draw', () => {
  it('[F5] the card falls back to its words and keeps the library error in the DOM', async () => {
    const { container } = render(surface({ lang: 'root = REJECT("x")', sessionId: 'chat-1' }))

    await waitFor(() => expect(container.querySelector('[data-openui="rejected"]')).not.toBeNull())
    expect(container.textContent).toContain('kata-kata asli')
    expect(container.querySelector('[data-openui-error]')?.getAttribute('data-openui-error')).toContain(
      'unknown component'
    )
  })
})
