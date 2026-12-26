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
import { host } from '@hermes/plugin-sdk'
import { Component, type ComponentType, createElement, type ReactNode, useEffect, useState } from 'react'

import { toolPrograms } from './intelligent-ui-gallery-programs'

/**
 * Whether the library is used at all is not this module's question: the one
 * switch is `openuiEnabled()` (`openui-surface.tsx`), and it covers the chat
 * cards, the `::openui` choice and the gallery together. What is left here is
 * the look the library is asked for.
 */

/** Which colour scheme the library's ThemeProvider is given. */
export const INTELLIGENT_UI_MODE_KEY = 'hermes.aero.openui.mode'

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

/** The renderer, once its chunk is here. `lang` is the program to draw; `sessionId`
 *  names the chat an answer from the card belongs to. */
type IntelligentUiRenderer = ComponentType<{
  lang: string
  onRefused?: () => void
  sessionId?: null | string
}>

let loading: Promise<IntelligentUiRenderer> | null = null

/**
 * Load the library and its theme provider once. No stylesheet is imported: the
 * package has a single export (`"."`) and no styles subpath, so the components
 * carry their own styling.
 */
export function loadIntelligentUiSurface(): Promise<IntelligentUiRenderer> {
  loading ??= (async () => {
    // Order matters: the destructuring below reads the third promise, so the module
    // with the extensions has to be third. The two stylesheets resolve to nothing.
    const [{ Renderer }, { ThemeProvider, library }, { extendIntelligentUiLibrary, runLibraryAction }] =
      await Promise.all([
        import('@openuidev/react-lang'),
        import('@openuidev/intelligent-ui-library'),
        import('./intelligent-ui-extensions'),
        import('./intelligent-ui-font.css'),
        import('./intelligent-ui-extensions.css'),
        import('./openui-touch-targets.css')
      ])
    // The demo's app-level additions (photo search, copy action), registered the way
    // their `src/lib/library.ts` registers them.
    const extended = extendIntelligentUiLibrary(library as unknown as { extend: (input: unknown) => unknown })
    const onAction = (event: never) => {
      void runLibraryAction(event)
    }
    const mode = intelligentUiMode()
    // The one theme key we fill: the demo draws in Inter, and the library leaves
    // this key unset so the app's face would otherwise show through. Colours,
    // radii and spacing stay the library's own.
    const theme = { intelligentFont: INTELLIGENT_UI_FONT }

    return (props: { lang: string; onRefused?: () => void; sessionId?: null | string }) =>
      createElement(
        ThemeProvider,
        { mode, lightTheme: theme, darkTheme: theme },
        createElement(Renderer as unknown as ComponentType<Record<string, unknown>>, {
          response: props.lang,
          library: extended as never,
          onAction: (event: LibraryEvent) => {
            // `@ToAssistant` is the card's answer to the reader: it belongs in the chat
            // that owns the card, not in the library's own action runner. The route is
            // the same one the `::ui` card uses (openui-chat-surface.tsx), including the
            // refusal the reader can see.
            if (event?.type === CONTINUE_CONVERSATION) {
              const text = messageOf(event)

              if (text.trim() && !host.composer.submit(props.sessionId ?? null, text)) {
                props.onRefused?.()
              }

              return
            }

            onAction(event as never)
          }
        })
      )
  })()

  return loading
}

/** The action a `@ToAssistant` control raises, from `BuiltinActionType` in react-lang. */
const CONTINUE_CONVERSATION = 'continue_conversation'

type LibraryEvent = {
  humanFriendlyMessage?: string
  params?: { message?: unknown }
  type?: string
}

/** The words an action carries back to the assistant. */
function messageOf(event: LibraryEvent): string {
  const message = event.params?.message

  return typeof message === 'string' && message.trim() ? message : (event.humanFriendlyMessage ?? '')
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
  const heading = choice.title || 'Pilih'

  // A card that cannot answer is the bug the reader reported: every row sets the
  // pick, and the button sends it. Same vocabulary as the library's own gallery
  // programs (`Pressable` rows + a `Button`), so the card looks like theirs.
  // `$sent` keeps the answered state in the card itself: after the answer leaves,
  // the card stays whole, the picked row stays marked, and the send control turns
  // into "Ubah pilihan" so the reader can take the answer back.
  lines.push('$picked = ""')
  lines.push('$sent = ""')
  lines.push(`root = Card([head, opts, submit], null, 3, 4)`)
  lines.push(
    `head = Col([Title(${JSON.stringify(heading)}, "md"), Caption($sent != "" ? "Terkirim: " + $sent : $picked == "" ? "Pilih satu opsi" : "Terpilih: " + $picked)], 1)`
  )
  lines.push(`opts = Col([${rows.join(', ')}], 2)`)
  choice.options.forEach((option, index) => {
    const label = JSON.stringify(option)

    lines.push(
      `o${index} = Pressable([Row([Icon($picked == ${label} ? "check-circle" : "circle", "sm", $picked == ${label} ? "success" : "faint"), Text(${label}, "sm", null, "semibold")], 2)], @Set($picked, ${label}), $picked == ${label}, 2)`
    )
  })
  lines.push(
    'submit = $sent != "" ? Button("Ubah pilihan", Action([@Set($sent, ""), @Set($picked, "")]), "outline", null, "sm", "rotate-ccw") : Button("Kirim pilihan", Action([@ToAssistant($picked), @Set($sent, $picked)]), "solid", null, "sm", null, $picked == "")'
  )

  return lines.join('\n')
}

/** The library object itself, for the gallery: a program's parse errors are reported
 *  through `Renderer`'s `onError`, and the report needs a name for each one. */
type GalleryParts = {
  Renderer: ComponentType<Record<string, unknown>>
  ThemeProvider: ComponentType<Record<string, unknown>>
  library: unknown
  onAction: (event: never) => void
  theme: Record<string, string>
}

let parts: Promise<GalleryParts> | null = null

/**
 * The pieces a caller needs to draw one program: the renderer, the extended
 * library, the action runner, and the theme wrapper.
 *
 * `ThemeProvider` is part of the bundle on purpose. Drawn without it the
 * library's components fall back to their light palette while the text inherits
 * the app's dark one, which is a card of pale grey words on a white panel — the
 * first chat cards did exactly that. The wrapper carries the font the demo
 * draws in and nothing else: colours, radii and spacing stay the library's own.
 */
export function loadGalleryParts() {
  parts ??= (async () => {
    const [{ Renderer }, { ThemeProvider, library }, { extendIntelligentUiLibrary, runLibraryAction }] =
      await Promise.all([
        import('@openuidev/react-lang'),
        import('@openuidev/intelligent-ui-library'),
        import('./intelligent-ui-extensions'),
        import('./intelligent-ui-font.css'),
        import('./intelligent-ui-extensions.css'),
        import('./openui-touch-targets.css')
      ])
    const extended = extendIntelligentUiLibrary(library as unknown as { extend: (input: unknown) => unknown })
    const theme = { intelligentFont: INTELLIGENT_UI_FONT }

    return {
      Renderer: Renderer as unknown as ComponentType<Record<string, unknown>>,
      ThemeProvider: ThemeProvider as unknown as ComponentType<Record<string, unknown>>,
      library: extended,
      onAction: (event: never) => {
        void runLibraryAction(event)
      },
      theme
    }
  })()

  return parts
}

export type IntelligentUiSurfaceProps = {
  /** The OpenUI Lang program, from `intelligentUiLangForChoice`. */
  lang: string
  /** The card's words, for a chunk that fails to arrive. */
  fallback: string
  /** The chat that owns the card; its answers go there and nowhere else. */
  sessionId?: null | string
}

export function IntelligentUiSurface({ fallback, lang, sessionId }: IntelligentUiSurfaceProps): ReactNode {
  const [Renderer, setRenderer] = useState<IntelligentUiRenderer | null>(null)
  const [failed, setFailed] = useState(false)
  const [refused, setRefused] = useState(false)

  useEffect(() => {
    let alive = true

    void loadIntelligentUiSurface().then(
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
    createElement(Renderer, { lang, onRefused: () => setRefused(true), sessionId: sessionId ?? null }),
    refused
      ? createElement(
          'p',
          { 'data-aero-intelligent-ui': 'refused', style: { font: '12px ui-sans-serif, system-ui', margin: '4px 0' } },
          'Jawaban tidak terkirim: chat pemilik kartu tidak tersedia.'
        )
      : null
  )
}


/**
 * One program's crash must not take the page with it: each example is drawn
 * inside this boundary, and a failure is recorded in the DOM as
 * `data-aero-intelligent-ui-example-error` so the report can name it instead of
 * guessing from a blank picture.
 */
class ExampleBoundary extends Component<
  { children: ReactNode; name: string },
  { message: string | null }
> {
  state: { message: string | null } = { message: null }

  static getDerivedStateFromError(error: unknown): { message: string } {
    return { message: error instanceof Error ? error.message : String(error) }
  }

  render(): ReactNode {
    if (this.state.message) {
      return createElement(
        'p',
        {
          'data-aero-intelligent-ui-example-error': this.props.name,
          style: { color: 'crimson', font: '12px ui-monospace, monospace', margin: '4px 0' }
        },
        `${this.props.name}: ${this.state.message}`
      )
    }

    return this.props.children
  }
}

/**
 * The library's own gallery, ported program for program, in the library's six
 * groups. `all` draws every program; a group name draws that group. Each program
 * sits in its own wrapper carrying `data-aero-intelligent-ui-example`, so a
 * picture can be taken of one example without cutting it out of a bigger frame.
 */
export const GALLERY_GROUPS = {
  layout: ['recipe', 'bill', 'room', 'wardrobe'],
  text: ['monty', 'savings', 'gdp'],
  inputs: ['bicycle', 'bike-repair', 'garden'],
  'media-data': ['clt', 'route', 'drones', 'dash-sales', 'dash-support'],
  play: ['origami', 'game']
} as const

export type GalleryGroup = keyof typeof GALLERY_GROUPS | 'all'

export function galleryPrograms(group: GalleryGroup): Array<{ example: string; code: string }> {
  const wanted: readonly string[] =
    group === 'all' ? Object.values(GALLERY_GROUPS).flat() : GALLERY_GROUPS[group]

  return toolPrograms
    .filter(program => wanted.includes(program.example))
    .map(program => ({ example: program.example, code: program.code }))
}

/**
 * One ported program: drawn inside its own boundary, with the parser's own errors
 * collected and written into the DOM. A program that will not parse says so by
 * name instead of leaving an empty box in the picture.
 */
function GalleryExample({ name, code }: { name: string; code: string }): ReactNode {
  const [Renderer, setRenderer] = useState<ComponentType<Record<string, unknown>> | null>(null)
  const [library, setLibrary] = useState<unknown>(null)
  const [onAction, setOnAction] = useState<((event: never) => void) | null>(null)
  const [errors, setErrors] = useState<string[]>([])

  useEffect(() => {
    let alive = true

    void loadGalleryParts().then(next => {
      if (alive) {
        setRenderer(() => next.Renderer)
        setLibrary(next.library)
        setOnAction(() => next.onAction)
      }
    })

    return () => {
      alive = false
    }
  }, [])

  const onError = (reported: Array<{ message?: string }>) => {
    const messages = reported.map(entry => entry.message ?? String(entry))
    setErrors(previous => (previous.join('|') === messages.join('|') ? previous : messages))
  }

  return createElement(
    'div',
    { 'data-aero-intelligent-ui-example': name },
    errors.length > 0
      ? createElement(
          'p',
          { 'data-aero-intelligent-ui-example-error': name, style: { color: 'crimson', font: '12px ui-monospace, monospace' } },
          `${name}: ${errors.join(' | ')}`
        )
      : null,
    Renderer && library
      ? createElement(ExampleBoundary, {
          name,
          children: createElement(Renderer as unknown as ComponentType<Record<string, unknown>>, {
            response: code,
            library,
            onAction: onAction ?? (() => undefined),
            onError
          } as Record<string, unknown>)
        })
      : createElement('p', { 'data-aero-intelligent-ui-example-pending': name }, `${name}: memuat...`)
  )
}

export type IntelligentUiGalleryProps = {
  /** Which group to draw, or `all`. */
  group: GalleryGroup
}

export function IntelligentUiGallery({ group }: IntelligentUiGalleryProps): ReactNode {
  // An unknown group (or none at all) draws the whole gallery rather than throwing:
  // a thrown render takes the transcript area with it, which is worse than a wide page.
  const resolved: GalleryGroup = group === 'all' || group in GALLERY_GROUPS ? group : 'all'
  const [Renderer, setRenderer] = useState<IntelligentUiRenderer | null>(null)
  const [failed, setFailed] = useState(false)

  useEffect(() => {
    let alive = true

    void loadIntelligentUiSurface().then(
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
    return createElement('p', { 'data-aero-intelligent-ui': 'unavailable' }, 'galeri gagal dimuat')
  }
  if (!Renderer) {
    // Say so instead of drawing nothing: a blank area is indistinguishable from a
    // directive the host dropped, and the picture has to name what happened.
    return createElement('p', { 'data-aero-intelligent-ui': 'loading' }, 'memuat renderer intelligent-ui...')
  }

  return createElement(
    'div',
    { className: 'hermes-intelligent-ui-gallery', 'data-aero-intelligent-ui': 'gallery', 'data-gallery-group': resolved },
    // The group as it arrived, on screen: a directive whose attributes were dropped
    // must say so instead of quietly drawing something else.
    createElement('p', { 'data-aero-intelligent-ui': 'debug', style: { font: '12px ui-monospace, monospace' } },
      `grup=${String(group)} dipakai=${resolved}`),
    galleryPrograms(resolved).map(program =>
      createElement(GalleryExample, { key: program.example, name: program.example, code: program.code })
    )
  )
}
