/**
 * Intelligent UI is native and opt-in: the core claims its transcript directives
 * itself, so a page opened with `?openui=1` draws the library's cards with no
 * plugin installed. There is one product surface here, Intelligent UI. OpenUI is
 * the framework under it, and its directive name is kept as an alias.
 *
 * Precedence is the contribution `order` (ascending; the first claim on a name
 * wins — see `claimFor` in `transcript-directive.tsx`):
 *
 *  - `::intelligentui` and its alias `::openui` are the core's own, claimed at
 *    `NATIVE_OPENUI_ORDER` (-1). Both draw the same Intelligent UI surface;
 *    nothing, plugin or not, may take them over.
 *  - `::ui` is the general card, so the core claims it LAST
 *    (`NATIVE_UI_ORDER`, 100): a plugin that ships a card design of its own
 *    takes it over, and this plain OpenUI card is the fallback.
 *
 * The hidden door (`?openui=1`, see `openui-surface.tsx`) opens all three claims:
 * without explicit opt-in the names are unregistered, so their text stays prose.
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
import { openUiLangEmissionContribution } from './lang-emission'
import { openUiProgramFor } from './openui-chat'
import { OpenUiChatSurface } from './openui-chat-surface'
import { openUiEmissionContribution } from './openui-emission'
import { type OpenUiChoice, openUiChoiceFromAttrs } from './openui-lang'
import { openuiEnabled, OpenUiGate } from './openui-surface'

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
 * The surface both directive names draw: `@openuidev/intelligent-ui-library` with
 * the library's own theme. `kind` only names the directive in the prose fallback,
 * so a reader can tell which one the model wrote; the drawing is the same.
 */
const intelligentUiDirective = (props: TranscriptDirectiveProps, kind: string): ReactNode => {
  if (props.streaming) {
    return null
  }

  const off = sourceProse(props, kind)

  // `::intelligentui{gallery="layout"}` draws the library's own gallery instead of a
  // single card: the ported programs, unchanged, grouped the way the library groups them.
  const group = (props.attrs.gallery ?? '').trim() as GalleryGroup

  if (group) {
    return createElement(OpenUiGate, { off }, createElement(IntelligentUiGallery, { group }))
  }

  const choice = openUiChoiceFromAttrs(props.attrs)

  if (!choice) {
    const title = (props.attrs.title ?? '').trim()

    return title ? createElement('p', { 'data-openui-fallback': kind }, title) : off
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
 * `::ui` drawn by OpenUI. A plugin that ships a card design of its own claims
 * `::ui` at the default order and wins, so this only draws on a page where no
 * such plugin is installed.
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

/** The core's own OpenUI contributions — the transcript directives, and the composer note that
 *  tells the model the surface is there; registered once, at boot. */
export const openUiNativeContributions: Contribution[] = [
  {
    id: 'transcript.openui',
    area: TRANSCRIPT_DIRECTIVE_AREA,
    order: NATIVE_OPENUI_ORDER,
    source: 'core',
    when: openuiEnabled,
    // `::openui` is an alias: the name is recognised, and it draws the same
    // Intelligent UI surface `::intelligentui` draws.
    data: {
      name: 'openui',
      render: (props: TranscriptDirectiveProps) => intelligentUiDirective(props, 'openui')
    } satisfies TranscriptDirectiveContribution
  },
  {
    id: 'transcript.intelligent-ui',
    area: TRANSCRIPT_DIRECTIVE_AREA,
    order: NATIVE_OPENUI_ORDER,
    source: 'core',
    when: openuiEnabled,
    data: {
      name: 'intelligentui',
      render: (props: TranscriptDirectiveProps) => intelligentUiDirective(props, 'intelligentui')
    } satisfies TranscriptDirectiveContribution
  },
  openUiEmissionContribution,
  openUiLangEmissionContribution,
  {
    id: 'transcript.ui',
    area: TRANSCRIPT_DIRECTIVE_AREA,
    order: NATIVE_UI_ORDER,
    source: 'core',
    when: openuiEnabled,
    data: { name: 'ui', render: uiDirective } satisfies TranscriptDirectiveContribution
  }
]
