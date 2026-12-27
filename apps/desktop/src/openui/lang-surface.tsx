'use client'

/**
 * An OpenUI Lang program drawn in the transcript.
 *
 * The program is the model's own output. It is parsed and rendered by the
 * official `Renderer` with the published Intelligent UI library
 * (`lang-library.tsx`), wrapped in the package's `ThemeProvider` so the cards
 * follow the app's light or dark theme.
 *
 * Interaction stays local: a slider or a checkbox changes the program's own
 * state, no model call. The three things that leave the program are the two
 * built-in steps (`@ToAssistant` starts a new turn, `@OpenUrl` opens a link)
 * and this app's `CopyToClipboard`. A program that cannot be drawn falls back
 * to its source, so the reader gets words rather than an empty card.
 */
import './lang-theme-scope.css'

import { createElement, type ReactNode, useEffect, useState } from 'react'

import { unescapeLangStrings } from './lang-escapes'

type Parts = {
  Renderer: any
  ThemeProvider: any
  darkTheme: any
  library: any
  lightTheme: any
  /** This app's own action runner; null when the event is the library's own step. */
  runAction?: (event: unknown) => unknown
}

let parts: Promise<Parts> | null = null

/** Load the renderer, the theme and the library once per page. */
export function loadLangParts(): Promise<Parts> {
  parts ??= Promise.all([
    import('@openuidev/react-lang'),
    import('@openuidev/react-components'),
    import('./lang-library'),
    import('./lang-theme')
  ]).then(([lang, components, library, theme]) => ({
    Renderer: (lang as any).Renderer,
    ThemeProvider: (components as any).ThemeProvider,
    darkTheme: (theme as any).langDarkTheme,
    library: (library as any).langLibrary,
    lightTheme: (theme as any).langLightTheme,
    runAction: (library as any).runLibraryAction as Parts['runAction']
  }))

  return parts
}

/** Light or dark, as the app itself is drawn right now. */
function readThemeMode(): 'light' | 'dark' {
  if (typeof document === 'undefined') {
    return 'light'
  }

  const root = document.documentElement
  const declared = (root.dataset.theme ?? root.dataset.colorScheme ?? '').toLowerCase()

  if (declared.includes('dark')) {
    return 'dark'
  }

  if (root.classList.contains('dark') || root.classList.contains('theme-dark')) {
    return 'dark'
  }

  return 'light'
}

export type OpenUiLangSurfaceProps = {
  /** Layout classes from the surrounding transcript, never a card of our own. */
  className?: string
  /** The program, exactly as the model wrote it (a fence around it is stripped). */
  lang: string
  /** Still arriving: the renderer draws what is complete and keeps state. */
  streaming?: boolean
  /** What the reader gets when the renderer cannot draw the program. */
  fallback: ReactNode
  /** A step the program asked the host to take. */
  onStep?: (step: { type: string; params: Record<string, unknown> }) => void
  /** Saved with the message so a form comes back filled. */
  onStateUpdate?: (state: Record<string, unknown>) => void
  initialState?: Record<string, unknown>
  /** Parse trouble, handed to the caller so it can be logged or corrected. */
  onErrors?: (errors: { message: string }[]) => void
}

/** Strip a fence the model wrapped the program in, if it wrapped one. */
export function programText(text: string): string {
  const fenced = /```(?:openui|openui-lang|oui)?\s*\n([\s\S]*?)```/i.exec(text)

  return (fenced?.[1] ?? text).trim()
}

/** Whether a message is a program rather than prose.
 *
 * A fenced program counts only when nothing but the fence is in the message.
 * An unfenced program counts when every line is an assignment (`root = ...`,
 * `$x = 1`, `title = Title(...)`), which is what the model writes.
 */
export function looksLikeProgram(text: string): boolean {
  const body = programText(text)

  if (!/^root\s*=/m.test(body)) {
    return false
  }

  if (/```/.test(text)) {
    return text.replace(/```[\s\S]*?```/g, '').trim().length === 0
  }

  const lines = body
    .split('\n')
    .map(line => line.trim())
    .filter(Boolean)

  return lines.length > 0 && lines.every(line => /^(\$?[A-Za-z_][\w$]*\s*=)|^\/\//.test(line))
}

export function OpenUiLangSurface({
  className,
  fallback,
  initialState,
  lang,
  onErrors,
  onStateUpdate,
  onStep,
  streaming = false
}: OpenUiLangSurfaceProps): ReactNode {
  const [loaded, setLoaded] = useState<Parts | null>(null)
  const [failed, setFailed] = useState(false)
  const [mode, setMode] = useState<'light' | 'dark'>(readThemeMode)

  useEffect(() => {
    let alive = true

    loadLangParts().then(
      next => {
        if (alive) {
          setLoaded(next)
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

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return
    }

    const observer = new MutationObserver(() => setMode(readThemeMode()))
    observer.observe(document.documentElement, { attributeFilter: ['class', 'data-theme'], attributes: true })

    return () => observer.disconnect()
  }, [])

  if (failed) {
    return createElement('div', { className, 'data-openui-lang': 'failed' }, fallback)
  }

  if (!loaded) {
    return createElement('div', { className, 'data-openui-lang': 'loading' })
  }

  const renderer = createElement(loaded.Renderer, {
    initialState,
    isStreaming: streaming,
    library: loaded.library,
    onAction: (event: { type: string; params?: Record<string, unknown> }) => {
      // The app's own action (`CopyToClipboard`) runs here; everything else is one
      // of the library's built-in steps, which the transcript routes.
      if (loaded.runAction?.(event)) {
        return
      }

      onStep?.({ type: event.type, params: event.params ?? {} })
    },
    onError: (errors: { message: string }[]) => onErrors?.(errors),
    onStateUpdate,
    // A program's own string escapes are characters by the time the renderer reads
    // them: the reference app writes `"one\ntwo"` and means a line break. Done here,
    // after `looksLikeProgram` has seen the program as written, so an escaped
    // newline inside a string never breaks a line of the program itself.
    response: unescapeLangStrings(programText(lang))
  })

  // The answer itself is the interface: this div is layout only — no border, no
  // background, no card. `display: contents` keeps the theme scope from adding a
  // box of its own, so a program's own primitives are the only boxes on screen.
  return createElement(
    'div',
    { className, 'data-openui-lang': 'ready' },
    createElement(
      loaded.ThemeProvider,
      {
        // The Intelligent UI layer re-declares the palette on its own wrapper, so
        // the same tokens are injected there too; see lang-theme-scope.css for
        // the two badge tokens the package does not expose as theme tokens.
        cssSelector:
          '[data-openui-scope], [data-openui-scope] [class*="openui-intelligent-theme"], [data-openui-scope] [class*="openui-theme-portal"]',
        darkTheme: loaded.darkTheme,
        lightTheme: loaded.lightTheme,
        mode
      },
      createElement('div', { 'data-openui-scope': '', style: { display: 'contents' } }, renderer)
    )
  )
}
