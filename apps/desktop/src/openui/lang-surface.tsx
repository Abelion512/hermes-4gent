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
 * and this app's `CopyToClipboard`. A program that cannot be drawn falls back to
 * `LangProgramNotice`: the reader gets a sentence saying so, never the model's
 * source. The source is OpenUI Lang, not an answer anyone can read.
 */
import './lang-theme-scope.css'

import { createElement, type ReactNode, useEffect, useState } from 'react'

import { looksLikeProgram, programAttempt, programText, renderableProgram } from './lang-program'

// Read in `markdown-text.tsx` to decide how a message is drawn; re-exported here
// so the transcript keeps importing them from the surface that draws them.
export { looksLikeProgram, programAttempt, programText }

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
export function readThemeMode(): 'light' | 'dark' {
  if (typeof document === 'undefined') {
    return 'light'
  }

  const root = document.documentElement

  // The app declares its own mode on <html> (`data-hermes-mode`), and that is
  // the only declaration this surface can trust: the theme provider paints a
  // `data-theme` of its own inside the scope it wraps, so looking for a
  // `[data-theme]` here reads back the value this component just wrote and the
  // transcript can never leave the mode it started in. On a phone whose app is
  // dark that left near-black text on a dark page.
  const appMode = (root.dataset.hermesMode ?? '').toLowerCase()

  if (appMode === 'dark' || appMode === 'light') {
    return appMode
  }

  const declared = (root.dataset.theme ?? root.dataset.colorScheme ?? '').toLowerCase()

  if (declared.includes('dark')) {
    return 'dark'
  }

  if (root.classList.contains('dark') || root.classList.contains('theme-dark')) {
    return 'dark'
  }

  if (typeof matchMedia === 'function' && matchMedia('(prefers-color-scheme: dark)').matches) {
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

/**
 * What the reader gets when a program cannot be drawn: one sentence, no source.
 *
 * The model's OpenUI Lang is a program, not prose: shown as text it reads as
 * noise. Saying plainly that the answer could not be drawn keeps the reader
 * oriented and keeps the transcript clean, and the failure stays in the DOM
 * (`data-openui-lang="notice"`) so it can be found and reported.
 */
export function LangProgramNotice({ className }: { className?: string }): ReactNode {
  return createElement(
    'p',
    {
      className,
      'data-openui-lang': 'notice',
      // Quiet: a card the renderer could not draw is not an error the reader
      // can act on, and shouting about it would draw more attention than the
      // answer it replaced.
      style: { color: 'var(--ui-text-tertiary, inherit)', fontSize: '0.8125rem', margin: 0 }
    },
    'Jawaban ini tidak bisa digambar sebagai UI.'
  )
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
    observer.observe(document.documentElement, { attributeFilter: ['class', 'data-theme', 'data-hermes-mode'], attributes: true })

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
    response: renderableProgram(lang)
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
