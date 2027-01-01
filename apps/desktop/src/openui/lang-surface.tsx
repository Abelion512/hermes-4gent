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
 * and this app's `CopyToClipboard`. A program that cannot be drawn says so in
 * words rather than as an empty card: a chunk that will not load and a program
 * the library rejects both name what failed, keep the program's own words under
 * the notice, and offer one retry that really tries again.
 */
import './lang-theme-card-set.css'
import './lang-theme-scope.css'

import { createElement, type ReactNode, useEffect, useRef, useState } from 'react'

import { Button } from '@/components/ui/button'
import { ErrorIcon } from '@/components/ui/error-state'

import {
  looksLikeProgram,
  programAttempt,
  programCandidate,
  programInTranscript,
  programText,
  renderableProgram
} from './lang-program'
import { messageOf } from './message-of'
import { CardRowRails } from './openui-card-rail'

// Read in `markdown-text.tsx` to decide how a message is drawn; re-exported here
// so the transcript keeps importing them from the surface that draws them.
export { looksLikeProgram, programAttempt, programCandidate, programInTranscript, programText }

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

/** Forget the loaded chunks so the next `loadLangParts` fetches them again.
 *  A failed import is cached as a rejected promise, so retrying without this
 *  would hand back the same failure forever. */
export function resetLangParts(): void {
  parts = null
}

type LangError = { message: string }

const MAX_DETAIL_CHARS = 160

/** The library's own words, on one line, short enough to read in a transcript
 *  row: the first message, clipped, plus how many more there were. */
export function failureDetail(errors: LangError[]): string {
  const first = (errors[0]?.message ?? '').replace(/\s+/g, ' ').trim()

  if (!first) {
    return ''
  }

  const clipped = first.length > MAX_DETAIL_CHARS ? `${first.slice(0, MAX_DETAIL_CHARS - 1)}…` : first
  const rest = errors.length - 1

  return rest > 0 ? `${clipped} (+${rest} lagi)` : clipped
}

/** The notice a failed program draws: what failed, why, and one retry. */
function LangFailure({
  detail,
  kind,
  onRetry,
  retrying
}: {
  detail: string
  kind: 'load' | 'program'
  onRetry: () => void
  retrying: boolean
}): ReactNode {
  return createElement(
    'div',
    {
      'aria-live': 'assertive',
      className:
        'flex flex-wrap items-center gap-x-2 gap-y-1 rounded-[6px] px-3 py-2 text-xs leading-5 text-(--ui-text-secondary) shadow-[inset_0_0_0_1px_color-mix(in_srgb,var(--ui-stroke-secondary)_45%,transparent)]',
      'data-openui-lang-failure': kind,
      role: 'alert'
    },
    createElement(ErrorIcon, { size: '0.875rem' }),
    createElement(
      'span',
      { className: 'min-w-0 flex-1' },
      createElement(
        'span',
        { className: 'font-medium text-(--ui-text-primary)' },
        kind === 'load' ? 'Tampilan ini tidak bisa dimuat.' : 'Tampilan ini gagal digambar.'
      ),
      detail ? createElement('span', { className: 'ml-1 break-words' }, detail) : null
    ),
    createElement(
      Button,
      { disabled: retrying, onClick: onRetry, size: 'xs', type: 'button', variant: 'outline' },
      retrying ? 'Mencoba…' : 'Coba lagi'
    )
  )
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
  /** The chat that owns this message: a program's hand-off is addressed to it and to nothing else. */
  sessionId?: null | string
  /** A step the program asked the host to take. */
  onStep?: (step: { type: string; params: Record<string, unknown> }) => void
  /** Saved with the message so a form comes back filled. */
  onStateUpdate?: (state: Record<string, unknown>) => void
  initialState?: Record<string, unknown>
  /** Parse trouble, handed to the caller so it can be logged or corrected. */
  onErrors?: (errors: { message: string }[]) => void
}

export function OpenUiLangSurface({
  className,
  fallback,
  initialState,
  lang,
  onErrors,
  onStateUpdate,
  onStep,
  sessionId = null,
  streaming = false
}: OpenUiLangSurfaceProps): ReactNode {
  const [loaded, setLoaded] = useState<Parts | null>(null)
  const [failed, setFailed] = useState(false)
  const [errors, setErrors] = useState<LangError[]>([])
  const [retrying, setRetrying] = useState(false)
  const [attempt, setAttempt] = useState(0)
  const [refused, setRefused] = useState(false)
  const [mode, setMode] = useState<'light' | 'dark'>(readThemeMode)

  useEffect(() => {
    let alive = true

    loadLangParts().then(
      next => {
        if (alive) {
          setLoaded(next)
          setRetrying(false)
        }
      },
      () => {
        if (alive) {
          setFailed(true)
          setRetrying(false)
        }
      }
    )

    return () => {
      alive = false
    }
  }, [attempt])

  // One retry for both failures: a rejected chunk is forgotten so it is fetched
  // again, a rejected program is drawn once more from the same words. The
  // attempt is also the renderer's key, so a retried program is a fresh parse
  // rather than the same broken state handed back.
  const retry = () => {
    setRetrying(true)
    setErrors([])

    if (failed) {
      resetLangParts()
      setFailed(false)
      setLoaded(null)
    }

    setAttempt(current => current + 1)
  }

  useEffect(() => {
    if (typeof document === 'undefined' || typeof MutationObserver === 'undefined') {
      return
    }

    const observer = new MutationObserver(() => setMode(readThemeMode()))
    observer.observe(document.documentElement, { attributeFilter: ['class', 'data-theme', 'data-hermes-mode'], attributes: true })

    return () => observer.disconnect()
  }, [])

  const rootRef = useRef<HTMLDivElement | null>(null)
  const detail = failureDetail(errors)
  // A program still arriving is allowed to be incomplete; only a settled answer
  // is judged, so a stream never flashes an error row over words that are
  // still being written.
  const rejected = !streaming && errors.length > 0

  if (failed) {
    return createElement(
      'div',
      { className, 'data-openui-lang': 'failed' },
      createElement(LangFailure, { detail, kind: 'load', onRetry: retry, retrying }),
      fallback
    )
  }

  if (!loaded) {
    return createElement('div', { className, 'data-openui-lang': 'loading' })
  }

  if (rejected) {
    return createElement(
      'div',
      {
        className,
        'data-openui-error': errors.map(entry => entry.message).join(' | '),
        'data-openui-lang': 'rejected'
      },
      createElement(LangFailure, { detail, kind: 'program', onRetry: retry, retrying }),
      fallback
    )
  }

  const renderer = createElement(loaded.Renderer, {
    initialState,
    isStreaming: streaming,
    key: attempt,
    library: loaded.library,
    onAction: (event: { type: string; params?: Record<string, unknown> }) => {
      // The app's own action (`CopyToClipboard`) runs here; everything else is one
      // of the library's built-in steps, which the transcript routes.
      if (loaded.runAction?.(event)) {
        return
      }

      // A hand-off is a message for the chat that owns the card, not a step for the
      // transcript to route: the submit names the owning session, the same
      // fail-closed route the answer cards use, and a refusal is said on screen
      // instead of swallowed.
      if (event.type === 'continue_conversation') {
        const text = messageOf(event)

        // The host is read when a hand-off actually happens, not when this module
        // loads: the SDK is large, and every importer of the transcript would
        // otherwise pay for it, tests included.
        if (text.trim()) {
          void import('@hermes/plugin-sdk').then(({ host }) => {
            setRefused(!host.composer.submit(sessionId, text))
          })
        }
      }

      onStep?.({ type: event.type, params: event.params ?? {} })
    },
    onError: (reported: LangError[]) => {
      setErrors(reported)
      onErrors?.(reported)
    },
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
    {
      className,
      'data-openui-lang': 'ready',
      // The rails below are what makes a three-card row scrollable by pointer;
      // `lang-theme-scope.css` only gives such a row its 220px floor here.
      'data-openui-rail-host': '',
      ref: rootRef,
      style: { position: 'relative' }
    },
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
    ),
    refused
      ? createElement(
          'p',
          {
            'data-openui-lang': 'refused',
            role: 'status',
            style: { color: 'var(--ui-text-tertiary, inherit)', fontSize: '0.8125rem', margin: '4px 0' }
          },
          'Jawaban tidak terkirim: chat pemilik kartu tidak tersedia.'
        )
      : null,
    createElement(CardRowRails, { containerRef: rootRef })
  )
}
