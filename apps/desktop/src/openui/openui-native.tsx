/**
 * OpenUI is native: the core claims its transcript directives itself, so a
 * fresh install draws OpenUI cards with no plugin installed and no flag to flip.
 *
 * Precedence is the contribution `order` (ascending; the first claim on a name
 * wins — see `claimFor` in `transcript-directive.tsx`):
 *
 *  - `::openui` and `::intelligentui` are OpenUI-only, so the core claims them
 *    at `NATIVE_OPENUI_ORDER` (-1). Nothing, plugin or not, may take them over.
 *  - `::ui` is the card Aero restyles, so the core claims it LAST
 *    (`NATIVE_UI_ORDER`, 100). With Aero installed the plugin's `ui` card wins
 *    and keeps the design layer; without it, this plain OpenUI card is what the
 *    reader gets. Exactly one renderer answers per name either way.
 *
 * The hidden door (`?openui=0`, see `openui-surface.tsx`) takes all three away:
 * with it closed the names are unregistered, so their text stays prose.
 */
import { createElement, type ReactNode } from 'react'

import type { Contribution } from '@/contrib/types'
import {
  TRANSCRIPT_DIRECTIVE_AREA,
  type TranscriptDirectiveContribution,
  type TranscriptDirectiveProps
} from '@/lib/transcript-directives'

import {
  type GalleryGroup,
  IntelligentUiGallery,
  intelligentUiLangForChoice,
  IntelligentUiSurface
} from './intelligent-ui-surface'
import { openUiProgramFor } from './openui-chat'
import { OpenUiChatSurface } from './openui-chat-surface'
import { type OpenUiChoice, openUiChoiceFromAttrs, openUiLangForChoice } from './openui-lang'
import { OpenUiGate, OpenUiSurface, openuiEnabled } from './openui-surface'

/** OpenUI-only names: claimed ahead of every plugin. */
export const NATIVE_OPENUI_ORDER = -1

/** `::ui` when no plugin supplies a card of its own: claimed after every plugin. */
export const NATIVE_UI_ORDER = 100

/**
 * A card the OpenUI path cannot draw still has words. Show them as prose: never
 * the directive syntax, never an empty card.
 */
const openUiProse = (choice: OpenUiChoice): string => [choice.title, choice.options.join(' · ')].filter(Boolean).join(': ')

/** The directive's own words, for the card that cannot be drawn. */
const sourceProse = (props: TranscriptDirectiveProps, kind: string): ReactNode =>
  createElement('p', { 'data-openui-fallback': kind }, props.source)

/**
 * `::openui {title="..." options="Satu|Dua"}` — the same choice data the `::ui`
 * card takes, drawn by OpenUI's own components.
 */
const openUiDirective = (props: TranscriptDirectiveProps): ReactNode => {
  if (props.streaming) {
    return null
  }

  const off = sourceProse(props, 'openui')
  const choice = openUiChoiceFromAttrs(props.attrs)

  if (!choice) {
    const title = (props.attrs.title ?? '').trim()

    return title ? createElement('p', { 'data-openui-fallback': 'openui' }, title) : off
  }

  return createElement(
    OpenUiGate,
    { off },
    createElement(OpenUiSurface, { lang: openUiLangForChoice(choice), fallback: openUiProse(choice) })
  )
}

/**
 * `::intelligentui {title="..." options="Satu|Dua"}` — the same choice data,
 * drawn by `@openuidev/intelligent-ui-library` with the library's own theme.
 */
const intelligentUiDirective = (props: TranscriptDirectiveProps): ReactNode => {
  if (props.streaming) {
    return null
  }

  const off = sourceProse(props, 'intelligent-ui')

  // `::intelligentui{gallery="layout"}` draws the library's own gallery instead of a
  // single card: the ported programs, unchanged, grouped the way the library groups them.
  const group = (props.attrs.gallery ?? '').trim() as GalleryGroup

  if (group) {
    return createElement(OpenUiGate, { off }, createElement(IntelligentUiGallery, { group }))
  }

  const choice = openUiChoiceFromAttrs(props.attrs)

  if (!choice) {
    const title = (props.attrs.title ?? '').trim()

    return title ? createElement('p', { 'data-openui-fallback': 'intelligent-ui' }, title) : off
  }

  return createElement(
    OpenUiGate,
    { off },
    createElement(IntelligentUiSurface, {
      lang: intelligentUiLangForChoice(choice),
      fallback: openUiProse(choice)
    })
  )
}

/**
 * `::ui` drawn by OpenUI with nothing under it. A plugin that ships a card
 * design of its own (Aero) claims `::ui` at the default order and wins, so this
 * only draws on a page where no such plugin is installed.
 */
const uiDirective = (props: TranscriptDirectiveProps): ReactNode => {
  if (props.streaming) {
    return null
  }

  const off = sourceProse(props, 'ui')
  const built = openUiProgramFor(props.attrs)

  if (!built) {
    return off
  }

  return createElement(
    OpenUiGate,
    { off },
    createElement(OpenUiChatSurface, { fallback: off, kind: built.kind, lang: built.lang, sessionId: props.sessionId })
  )
}

/** The core's own transcript directives; registered once, at boot. */
export const openUiNativeContributions: Contribution[] = [
  {
    id: 'transcript.openui',
    area: TRANSCRIPT_DIRECTIVE_AREA,
    order: NATIVE_OPENUI_ORDER,
    source: 'core',
    when: openuiEnabled,
    data: { name: 'openui', render: openUiDirective } satisfies TranscriptDirectiveContribution
  },
  {
    id: 'transcript.intelligent-ui',
    area: TRANSCRIPT_DIRECTIVE_AREA,
    order: NATIVE_OPENUI_ORDER,
    source: 'core',
    when: openuiEnabled,
    data: { name: 'intelligentui', render: intelligentUiDirective } satisfies TranscriptDirectiveContribution
  },
  {
    id: 'transcript.ui',
    area: TRANSCRIPT_DIRECTIVE_AREA,
    order: NATIVE_UI_ORDER,
    source: 'core',
    when: openuiEnabled,
    data: { name: 'ui', render: uiDirective } satisfies TranscriptDirectiveContribution
  }
]

// TEMPORARY diagnostic (delete once the claim is fixed): print what the
// transcript.directives area actually holds in the running app, and what the
// hidden door says, once at boot. The E2E lane reads it from the page console.
if (typeof window !== 'undefined') {
  setTimeout(() => {
    void import('@/contrib/registry').then(({ registry }) => {
      const names = registry
        .getArea(TRANSCRIPT_DIRECTIVE_AREA)
        .map(c => (c.data as TranscriptDirectiveContribution | undefined)?.name)
        .filter(Boolean)

      console.info('[openui-claim]', JSON.stringify({ enabled: openuiEnabled(), names }))
    })
  }, 3000)
}
