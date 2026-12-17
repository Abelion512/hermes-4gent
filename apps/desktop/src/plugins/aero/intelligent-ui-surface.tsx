/**
 * The Intelligent UI surface: a transcript card drawn by
 * `@openuidev/intelligent-ui-library` (the package the thesysdev demo ships),
 * behind a flag that is off by default.
 *
 * The react-ui path (`openui-surface.tsx`) is untouched by this module: it has
 * its own flag, its own stylesheet and its own Lang library. This one renders
 * the library's own components with the library's own theme, as the demo does,
 * so the comparison is of the package as shipped and not of a repaint.
 *
 * Nothing here imports the package at module scope; `loadIntelligentUiSurface`
 * reaches it, so a flag-off app never downloads it.
 */
import { type ComponentType, createElement, type ReactNode, useEffect, useState } from 'react'

/**
 * The switch. The chat answer layer draws through this library by default; the
 * key is a kill switch, not an opt-in: `localStorage['hermes.aero.openui.library']
 * = '0'` (or `VITE_AERO_INTELLIGENT_UI=0`) stops it in a running app without a
 * rebuild. Any other value, including an unreadable store, leaves it on.
 */
export const INTELLIGENT_UI_FLAG_KEY = 'hermes.aero.openui.library'

/** Which colour scheme the library's ThemeProvider is given. */
export const INTELLIGENT_UI_MODE_KEY = 'hermes.aero.openui.mode'

export function intelligentUiEnabled(): boolean {
  try {
    const stored = globalThis.localStorage?.getItem(INTELLIGENT_UI_FLAG_KEY)
    if (stored === '0' || stored === 'false') {
      return false
    }
  } catch {
    // Blocked storage is not a request to stop drawing the chat layer.
  }

  return import.meta.env?.VITE_AERO_INTELLIGENT_UI !== '0'
}

/**
 * The mode the library is asked for. Default `dark`, because the app opens in a
 * dark skin; a picture of both is what the owner asked for, so the key exists
 * rather than the mode being fixed at the call site.
 */
export function intelligentUiMode(): 'light' | 'dark' {
  try {
    if (globalThis.localStorage?.getItem(INTELLIGENT_UI_MODE_KEY) === 'light') {
      return 'light'
    }
  } catch {
    // Blocked storage falls back to the app's own dark default.
  }

  return 'dark'
}

/** The face the library's demo draws in, loaded by `intelligent-ui-font.css`. */
export const INTELLIGENT_UI_FONT = "'Inter', system-ui, sans-serif"

/** The renderer, once its chunk is here. `lang` is the program to draw. */
type IntelligentUiRenderer = ComponentType<{ lang: string }>

let loading: Promise<IntelligentUiRenderer> | null = null

/**
 * Load the library and its theme provider once. No stylesheet is imported: the
 * package has a single export (`"."`) and no styles subpath, so the components
 * carry their own styling.
 */
export function loadIntelligentUiSurface(): Promise<IntelligentUiRenderer> {
  loading ??= (async () => {
    const [{ Renderer }, { ThemeProvider, library }] = await Promise.all([
      import('@openuidev/react-lang'),
      import('@openuidev/intelligent-ui-library'),
      import('./intelligent-ui-font.css')
    ])
    const mode = intelligentUiMode()
    // The one theme key we fill: the demo draws in Inter, and the library leaves
    // this key unset so the app's face would otherwise show through. Colours,
    // radii and spacing stay the library's own.
    const theme = { intelligentFont: INTELLIGENT_UI_FONT }

    return (props: { lang: string }) =>
      createElement(
        ThemeProvider,
        { mode, lightTheme: theme, darkTheme: theme },
        createElement(Renderer, { response: props.lang, library })
      )
  })()

  return loading
}

/**
 * A choice card in the library's own vocabulary: `Card` around a `Col` of
 * `Pressable` rows. Their gallery programs build selectable rows exactly this
 * way (`tool-programs.ts`, the shopping list and cooking plan examples), and
 * the library has no OptionCards component at all.
 */
export function intelligentUiLangForChoice(choice: {
  title: string
  options: readonly string[]
}): string {
  const lines: string[] = []
  const rows = choice.options.map((option, index) => `o${index}`)

  lines.push(`root = Card([head, opts], null, 3, 4)`)
  lines.push(`head = Col([Title(${JSON.stringify(choice.title)}, "md")], 1)`)
  lines.push(`opts = Col([${rows.join(', ')}], 2)`)
  choice.options.forEach((option, index) => {
    lines.push(`o${index} = Pressable([Text(${JSON.stringify(option)}, "sm", null, "semibold")], null, false, 3)`)
  })

  return lines.join('\n')
}

export type IntelligentUiSurfaceProps = {
  /** The OpenUI Lang program, from `intelligentUiLangForChoice`. */
  lang: string
  /** The card's words, for a chunk that fails to arrive. */
  fallback: string
}

export function IntelligentUiSurface({ lang, fallback }: IntelligentUiSurfaceProps): ReactNode {
  const [Renderer, setRenderer] = useState<IntelligentUiRenderer | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true

    loadIntelligentUiSurface().then(
      next => {
        if (alive) {
          setRenderer(() => next)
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

  if (failed) {
    return createElement('p', { 'data-aero-intelligent-ui': 'unavailable' }, fallback)
  }
  if (!Renderer) {
    return null
  }

  return createElement(
    'div',
    { className: 'hermes-intelligent-ui-surface', 'data-aero-intelligent-ui': 'surface' },
    createElement(Renderer, { lang })
  )
}
