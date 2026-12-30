/**
 * One tool call drawn by the Intelligent UI library.
 *
 * Visual mode keeps one transcript: the rows are the same rows, and the mode
 * only decides what they are drawn with (`thread/visual-thread.tsx`). This is
 * the drawing for a tool row: the library's own `Card`, from the program
 * `tool-call-program.ts` builds out of the row's title, arguments and state.
 *
 * Three rules, the same ones the answer cards keep:
 *
 *  - A row is never lost. Until the library's chunk is here, and whenever it
 *    fails, the caller's `fallback` — the row's own title, in the app's type —
 *    is drawn instead of a blank slot.
 *  - The card carries its own theme. The transcript's theme scope is a separate
 *    change; this card must read the same whether or not that scope is mounted,
 *    so it wraps itself in the library's provider the way the chat cards do.
 *  - The DOM says who drew the card (`data-openui-tool`), so a screenshot test
 *    can count library rows against native ones without guessing.
 */
import { useStore } from '@nanostores/react'
import { createElement, type ReactNode, useEffect, useState } from 'react'

import { $uiMode } from '@/store/ui-mode'

import { loadGalleryParts } from './intelligent-ui-surface'

type Parts = Awaited<ReturnType<typeof loadGalleryParts>>

/**
 * Whether appearance is Visual. The one switch every OpenUI surface reads is
 * the library's own (`openui-surface.tsx`); this is the transcript's, which is
 * the same store the Appearance page writes.
 */
export function useVisualToolCalls(): boolean {
  const mode = useStore($uiMode)

  return mode === 'visual'
}

export type ToolCallCardProps = {
  /** The program from `toolCallLang` / `delegateLang`; null draws the fallback. */
  lang: null | string
  /** The row's own words, drawn until the card can be. */
  fallback: ReactNode
}

export function ToolCallCard({ fallback, lang }: ToolCallCardProps): ReactNode {
  const [parts, setParts] = useState<Parts | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    if (!lang) {
      return
    }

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
  }, [lang])

  if (!lang) {
    return createElement('span', { 'data-openui-tool': 'plain' }, fallback)
  }

  if (failed || !parts) {
    // The chunk is a few hundred kilobytes; the row's own words are already
    // right, so they carry the wait and the failure both.
    return createElement(
      'span',
      { 'data-openui-tool': failed ? 'unavailable' : 'loading' },
      fallback
    )
  }

  return createElement(
    'div',
    { className: 'hermes-openui-tool', 'data-openui-tool': 'card' },
    createElement(
      parts.ThemeProvider,
      { darkTheme: parts.theme, lightTheme: parts.theme, mode: 'light' },
      createElement(parts.Renderer as never, {
        library: parts.library,
        onAction: parts.onAction,
        // A program this module wrote must parse; when it does not, the row's
        // own words are what the reader gets rather than an empty box.
        onError: () => setFailed(true),
        response: lang
      })
    )
  )
}
