/**
 * One OpenUI card, drawn by core.
 *
 * The transcript hands a `::ui{...}` directive here before it asks the plugin
 * registry, so a card draws with every plugin disabled: OpenUI is chat UI, not a
 * feature of one. The renderer is the library the app already ships for the
 * gallery; nothing is imported at module scope, so an app that never sees a
 * directive never downloads it.
 *
 * Two behaviours matter more than the drawing:
 *
 *  - A card is never lost. While the chunk loads the wrapper says `loading`; a
 *    chunk that fails, or a program the library rejects, draws the paragraph's own
 *    text, so the reader still gets the answer they were sent.
 *  - The DOM says who drew the card (`data-openui`), so a screenshot test can count
 *    cards against fallbacks without guessing.
 */
import { type ComponentType, createElement, type ReactNode, useEffect, useState } from 'react'

// The library's own look: its demo face and the styles its photo placeholder needs.
// Core owns these copies so a card draws the same with every plugin disabled; the
// relative font path is the same depth as the Aero copy's, so nothing else moves.
import './library-font.css'
import './library-extensions.css'
import { openUiProgramFor } from './programs'

type Parts = {
  Renderer: ComponentType<Record<string, unknown>>
  ThemeProvider: ComponentType<Record<string, unknown>>
  library: unknown
  onAction: (event: never) => void
  theme: unknown
}

let partsPromise: Promise<Parts> | null = null

/** The renderer, its theme and the library, fetched once and shared by every card. */
function loadParts(): Promise<Parts> {
  partsPromise ??= (async () => {
    const [intelligentUi] = await Promise.all([
      import('@openuidev/intelligent-ui-library'),
      import('@openuidev/react-lang')
    ])
    const lib = intelligentUi as unknown as Parts & { darkTheme?: unknown }

    return {
      Renderer: lib.Renderer,
      ThemeProvider: lib.ThemeProvider,
      library: lib.library,
      onAction: lib.onAction,
      theme: lib.darkTheme ?? lib.theme
    }
  })()

  return partsPromise
}

export type OpenUiCardProps = {
  /** The directive's attributes, exactly as the model wrote them. */
  attrs: Readonly<Record<string, string>>
  /** The paragraph's own text, drawn when the library cannot draw this card. */
  fallback: ReactNode
  /** Which colour scheme the library is asked for. */
  mode?: 'light' | 'dark'
}

export function OpenUiCard({ attrs, fallback, mode = 'dark' }: OpenUiCardProps) {
  const program = openUiProgramFor(attrs)
  const [parts, setParts] = useState<Parts | null>(null)
  const [failed, setFailed] = useState(false)
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    let alive = true

    loadParts().then(
      loaded => {
        if (alive) {
          setParts(loaded)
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

  if (!program) {
    return createElement('div', { 'data-openui': 'unavailable' }, fallback)
  }

  if (failed || errors.length > 0) {
    return createElement(
      'div',
      {
        'data-openui': failed ? 'unavailable' : 'rejected',
        'data-openui-kind': program.kind,
        'data-openui-error': errors.join(' | ')
      },
      fallback
    )
  }

  if (!parts) {
    return createElement('div', { 'data-openui': 'loading', 'data-openui-kind': program.kind })
  }

  return createElement(
    'div',
    {
      className: 'hermes-openui-chat hermes-intelligent-ui-surface',
      'data-openui': 'card',
      'data-openui-kind': program.kind
    },
    createElement(
      parts.ThemeProvider,
      { darkTheme: parts.theme, lightTheme: parts.theme, mode },
      createElement(parts.Renderer as unknown as ComponentType<Record<string, unknown>>, {
        library: parts.library,
        onAction: (event: { type: string }) => parts.onAction(event as never),
        onError: (reported: Array<{ message?: string }>) =>
          setErrors(reported.map(entry => entry.message ?? String(entry))),
        response: program.lang
      })
    )
  )
}
