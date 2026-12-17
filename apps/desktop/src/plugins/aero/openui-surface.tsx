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
 * The switch. The path is on by default: a `::openui` answer renders through
 * OpenUI in the product, not only in a test. `localStorage['hermes.aero.openui']
 * = '0'` turns it off in a running app without a rebuild, and
 * `VITE_AERO_OPENUI=0` does the same for a build, so a bad release can be
 * stopped without waiting for a patch. Blocked storage is not an opt-out.
 */
export const OPENUI_FLAG_KEY = 'hermes.aero.openui'

/** Which look the selected marker takes; see `openuiStyle`. */
export const OPENUI_STYLE_KEY = 'hermes.aero.openui.style'

/**
 * Which look the surface takes. `hermes.aero.openui.style = 'library'` keeps
 * OpenUI's own selected style (its accent and border); anything else uses the
 * monochrome override. Read once per load, like the switch above.
 */
export function openuiStyle(): 'library' | 'monochrome' {
  try {
    if (globalThis.localStorage?.getItem(OPENUI_STYLE_KEY) === 'library') {
      return 'library'
    }
  } catch {
    // Blocked storage is not a request for the library look.
  }

  return 'monochrome'
}

export function openuiEnabled(): boolean {
  try {
    const stored = globalThis.localStorage?.getItem(OPENUI_FLAG_KEY)
    if (stored === '0' || stored === 'false') {
      return false
    }
    if (stored === '1' || stored === 'true') {
      return true
    }
  } catch {
    // Blocked storage (privacy mode, sandboxed frame) is not an opt-out.
  }

  return import.meta.env?.VITE_AERO_OPENUI !== '0'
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
    // Two looks are on the table, and the owner picks from pictures of both in the
    // running app: the library's own selected style ('library'), and the monochrome
    // override ('monochrome', the default). The switch only decides whether the
    // override stylesheet is fetched, so the geometry is the same in both.
    const [{ Renderer }, { openuiChatLibrary }] = await Promise.all([
      import('@openuidev/react-lang'),
      import('@openuidev/react-ui/genui-lib'),
      import('@openuidev/react-ui/layered/styles/index.css'),
      openuiStyle() === 'library' ? Promise.resolve({}) : import('./openui-monochrome.css')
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
