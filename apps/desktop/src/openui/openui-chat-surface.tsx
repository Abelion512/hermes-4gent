/**
 * One chat card drawn by OpenUI.
 *
 * The transcript hands a `::ui` card to this component when the switch is on
 * (`openui-chat.ts` builds the program). The renderer is the same
 * `@openuidev/intelligent-ui-library` the gallery draws with, reached through
 * `loadGalleryParts`, so the chat and the gallery can never drift into two
 * different libraries.
 *
 * Three behaviours matter more than the drawing itself:
 *
 *  - A card is never lost. While the chunk loads the wrapper says `loading`; a
 *    chunk that fails, or a program the library rejects, draws the source prose
 *    the caller preserved, so the reader still gets the answer they were sent.
 *  - An answer goes to the chat that owns the card. `@ToAssistant` arrives as a
 *    `continue_conversation` action; it is submitted through the owning session's
 *    composer (the same fail-closed route the transcript uses), and a refusal
 *    is said on screen instead of swallowed.
 *  - The DOM says who drew the card (`data-openui`), so a screenshot test can
 *    count OpenUI cards against baseline ones without guessing.
 */
import { host } from '@hermes/plugin-sdk'
import { type ComponentType, createElement, type ReactNode, useEffect, useState } from 'react'

import { loadGalleryParts } from './intelligent-ui-surface'
import { unescapeLangStrings } from './lang-escapes'

type Parts = Awaited<ReturnType<typeof loadGalleryParts>>

export type OpenUiChatSurfaceProps = {
  /** The OpenUI Lang program, from `openUiLangForCard`. */
  lang: string
  /** The card kind, for the DOM and for the picture's name. */
  kind: string
  /** The chat that owns the card; a submit is addressed to it and to nothing else. */
  sessionId: null | string
  /** The source prose, drawn when the library cannot draw this card. */
  fallback: ReactNode
}

/** The words an action carries back to the assistant. */
function messageOf(event: { humanFriendlyMessage?: string; params?: Record<string, unknown> }): string {
  const message = event.params?.message

  return typeof message === 'string' && message.trim() ? message : (event.humanFriendlyMessage ?? '')
}

export function OpenUiChatSurface({ fallback, kind, lang, sessionId }: OpenUiChatSurfaceProps): ReactNode {
  const [parts, setParts] = useState<Parts | null>(null)
  const [failed, setFailed] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [refused, setRefused] = useState(false)

  useEffect(() => {
    let alive = true

    void loadGalleryParts().then(
      next => {
        if (alive) {
          setParts(next)
        }
      },
      () => {
        if (alive) {
          setFailed(true)
        }
      }
    )

    return () => {
      alive = false
    }
  }, [])

  // A program the library rejects is a finding, not a blank card: the source
  // prose is drawn and the DOM keeps the library's own words for the report.
  if (failed || errors.length > 0) {
    return createElement(
      'div',
      {
        'data-openui': failed ? 'unavailable' : 'rejected',
        'data-openui-kind': kind,
        'data-openui-error': errors.join(' | ')
      },
      fallback
    )
  }

  if (!parts) {
    return createElement('div', { 'data-openui': 'loading', 'data-openui-kind': kind })
  }

  // Everything that is not the assistant hand-off belongs to the library's own
  // action runner (the copy action, and whatever the package ships next), which
  // `loadGalleryParts` already wraps: this module never imports the packages
  // itself, so a flag-off app never loads them.
  const onAction = (event: { humanFriendlyMessage?: string; params?: Record<string, unknown>; type: string }) => {
    if (event.type !== 'continue_conversation') {
      parts.onAction(event as never)

      return
    }

    const text = messageOf(event)

    if (text.trim() && !host.composer.submit(sessionId, text)) {
      setRefused(true)
    }
  }

  // Visual is light for now, by the owner's decision: the reference app's chat is
  // light, and matching it is how this pass gets judged. The dark scheme is kept
  // in `lang-theme.ts` and comes back as its own patch, not deleted here.
  const mode = 'light'

  return createElement(
    'div',
    { className: 'hermes-openui-chat', 'data-openui': 'card', 'data-openui-kind': kind },
    // The theme wrapper is what keeps the library's own palette and the app's text
    // colour from mixing: without it the card is a white panel of pale grey words.
    createElement(
      parts.ThemeProvider,
      { darkTheme: parts.theme, lightTheme: parts.theme, mode },
      createElement(parts.Renderer as unknown as ComponentType<Record<string, unknown>>, {
        library: parts.library,
        onAction,
        onError: (reported: Array<{ message?: string }>) =>
          setErrors(reported.map(entry => entry.message ?? String(entry))),
        // Escapes the program wrote inside its strings are characters by now, so a
        // `\n` in a reference program is a line break instead of two visible letters.
        response: unescapeLangStrings(lang)
      })
    ),
    refused
      ? createElement(
          'p',
          { 'data-openui': 'refused', style: { font: '12px ui-sans-serif, system-ui', margin: '4px 0 0' } },
          'Jawaban tidak terkirim: chat pemilik kartu tidak tersedia.'
        )
      : null
  )
}
