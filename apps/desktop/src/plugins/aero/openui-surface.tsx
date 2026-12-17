/**
 * The OpenUI surface: a transcript card drawn by the real OpenUI library
 * (`@openuidev/react-lang` + `@openuidev/react-ui`), behind a flag that is off
 * by default.
 *
 * Nothing in this module imports an OpenUI package at module scope. The
 * packages and their stylesheet are reached through `loadOpenUiSurface`, so a
 * flag-off app never downloads the renderer: the chunk is still emitted into
 * dist, it is just not on the load path, and the flag-off tests need no
 * packages installed.
 */
import { type ComponentType, createElement, type ReactNode, useEffect, useState } from 'react'

/**
 * The flag. `localStorage['hermes.aero.openui'] = '1'` turns the path on for a
 * running app without a rebuild; `VITE_AERO_OPENUI=1` turns it on for a build.
 * Anything else, including a storage that refuses to answer, means off.
 */
export const OPENUI_FLAG_KEY = 'hermes.aero.openui'

export function openuiEnabled(): boolean {
  try {
    const stored = globalThis.localStorage?.getItem(OPENUI_FLAG_KEY)
    if (stored === '1' || stored === 'true') {
      return true
    }
    if (stored === '0' || stored === 'false') {
      return false
    }
  } catch {
    // Blocked storage (privacy mode, sandboxed frame) is not an opt-in.
  }

  return import.meta.env?.VITE_AERO_OPENUI === '1'
}

/** The renderer, once its chunk is here. `lang` is the program to draw. */
type OpenUiRenderer = ComponentType<{ lang: string }>

let loading: Promise<OpenUiRenderer> | null = null

/**
 * Load the renderer and its stylesheet once. The layered stylesheet lands in
 * `@layer openui`, so it cannot outrank the app's own theme; the monochrome
 * override follows it, variable-only.
 */
export function loadOpenUiSurface(): Promise<OpenUiRenderer> {
  loading ??= (async () => {
    const [{ Renderer }, { openuiChatLibrary }] = await Promise.all([
      import('@openuidev/react-lang'),
      import('@openuidev/react-ui/genui-lib'),
      import('@openuidev/react-ui/layered/styles/index.css'),
      import('./openui-monochrome.css')
    ])

    return (props: { lang: string }) => createElement(Renderer, { response: props.lang, library: openuiChatLibrary })
  })()

  return loading
}

export type OpenUiSurfaceProps = {
  /** The OpenUI Lang program, from `openUiLangForChoice`. */
  lang: string
  /** The card's words, for a chunk that fails to arrive. */
  fallback: string
}

/**
 * The wrapper exists so the app's theme can hand this subtree a background
 * later: the container carries no colour of its own, and OpenUI's own surfaces
 * keep their default look.
 */
export function OpenUiSurface({ lang, fallback }: OpenUiSurfaceProps): ReactNode {
  const [Renderer, setRenderer] = useState<OpenUiRenderer | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true

    loadOpenUiSurface().then(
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
    return createElement('p', { 'data-aero-openui': 'unavailable' }, fallback)
  }
  if (!Renderer) {
    return null
  }

  return createElement(
    'div',
    { className: 'hermes-openui-surface', 'data-aero-openui': 'surface' },
    createElement(Renderer, { lang })
  )
}
