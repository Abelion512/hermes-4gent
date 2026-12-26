/**
 * The OpenUI surface: a transcript card drawn by the real OpenUI library
 * (`@openuidev/react-lang` + `@openuidev/react-ui`). It is native to the app —
 * the core registers the directives that draw through it, so it needs no plugin
 * installed and no setting flipped.
 *
 * Nothing in this module imports an OpenUI package at module scope. The
 * packages and their stylesheet are reached through `loadOpenUiSurface`, so a
 * page that never draws a card never downloads the renderer: the chunk is still
 * emitted into dist, it is just not on the load path, and the tests that never
 * mount a card need no packages installed.
 */
import { type ComponentType, createElement, type ReactNode, useEffect, useState } from 'react'

/**
 * THE switch. Every OpenUI surface in the app reads it and nothing else: the
 * chat's `::ui` cards, the `::openui` choice, and the library's own gallery.
 *
 * Hermes UI is the default chat, exactly as it was before OpenUI existed: with
 * nothing in the address bar, no OpenUI directive is claimed and nothing is
 * drawn, so an ordinary page behaves as it always did. OpenUI is opted into for
 * one page with `?openui=1` (`true`/`on`/`yes` too, in the query or the hash).
 * The old `?openui=0` still reads as off, so a link that carried it keeps
 * working. There is deliberately no second flag and no build-time twin: one
 * door, opened from the address bar.
 */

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

/** The hidden door's parameter, read from the query string or the hash. */
export const OPENUI_DOOR_PARAM = 'openui'

/** Off only when the address bar says so; everything else is on. */
export function openuiEnabled(): boolean {
  try {
    const location = globalThis.location

    if (!location) {
      return false
    }

    const query = new URLSearchParams(location.search ?? '').get(OPENUI_DOOR_PARAM)
    const hash = new URLSearchParams((location.hash ?? '').replace(/^#/, '')).get(OPENUI_DOOR_PARAM)
    const door = (query ?? hash ?? '').trim().toLowerCase()

    // Opt-in only. `?openui=0`, an empty value or no parameter at all all mean
    // Hermes UI, which is what the chat has always been.
    return door === '1' || door === 'true' || door === 'on' || door === 'yes'
  } catch {
    // No address bar to read (a worker, a frame without one): the default, Hermes UI.
    return false
  }
}

/** The door, live: a surface that calls this asks the address bar on every render. */
export function useOpenuiEnabled(): boolean {
  return openuiEnabled()
}

/**
 * The one door every OpenUI surface goes through. `off` is what the reader gets
 * when the switch is off, and it is a real alternative — the Aero card for
 * `::ui`, the directive's own words for the OpenUI-only ones — never an empty
 * slot.
 */
export function OpenUiGate({ children, off }: { children?: ReactNode; off: ReactNode }): ReactNode {
  return useOpenuiEnabled() ? children : off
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
      // The 44px target is not a look, so it loads in both styles.
      import('./openui-touch-targets.css'),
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
