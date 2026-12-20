/**
 * Aero — Intelligent UI. Native transcript cards rendered inline through the
 * plugin transcript-directive area.
 *
 * Ported from the Stellarium plugin (`plugins/aero/desktop/src`); the bundled
 * core (`aero-baseline.mjs`) and the card modules are copies of that source, so
 * this file only declares the registration shape the 4gent plugin host expects
 * plus the fallback guard described below.
 */
import {
  type HermesPlugin,
  host,
  type PluginContext,
  TRANSCRIPT_DIRECTIVE_AREA,
  type TranscriptDirectiveContribution,
  type TranscriptDirectiveProps,
} from '@hermes/plugin-sdk'
import { createElement, type ReactNode } from 'react'

import {
  type GalleryGroup,
  IntelligentUiGallery,
  intelligentUiLangForChoice,
  IntelligentUiSurface
} from '../../openui/intelligent-ui-surface'
import { openUiProgramFor } from '../../openui/openui-chat'
import { OpenUiChatSurface } from '../../openui/openui-chat-surface'
import { type OpenUiChoice, openUiChoiceFromAttrs, openUiLangForChoice } from '../../openui/openui-lang'
import { openuiEnabled, OpenUiGate, OpenUiSurface } from '../../openui/openui-surface'
import { VisualModeSetting } from '../../openui/visual-mode-setting'

import aero from './aero-baseline.mjs'
import { visualCardRenderer, visualCardsRenderer } from './visual-card.mjs'

/** A wizard with fewer steps than this is not a card, it is a broken one. */
const MIN_WIZARD_STEPS = 2

/** Mirrors the baseline: `kind` is trimmed, an absent kind means wizard, and rows fall back to `items`. */
const kindOf = (attrs: Readonly<Record<string, string>>): string =>
  typeof attrs.kind === 'string' && attrs.kind.trim() ? attrs.kind.trim() : 'wizard'

const rowsOf = (attrs: Readonly<Record<string, string>>): string[] =>
  (attrs.steps || attrs.items || '')
    .split('|')
    .map(row => row.trim())
    .filter(Boolean)

/**
 * An incomplete wizard used to render as a card frame with a title and nothing
 * inside. Show its words as prose instead: never the directive syntax, never an
 * empty card. A card with no words at all renders nothing.
 */
const wizardFallback = (props: TranscriptDirectiveProps): ReactNode => {
  const title = (props.attrs.title ?? '').trim()
  const rows = rowsOf(props.attrs)
  const text = rows.length === 1 ? [title, rows[0]].filter(Boolean).join(': ') : title

  return text ? createElement('p', { 'data-aero-fallback': 'wizard' }, text) : null
}

const guardWizard = (render: (props: TranscriptDirectiveProps) => ReactNode) => {
  return (props: TranscriptDirectiveProps): ReactNode => {
    // Streaming and kind validation belong to the baseline: it shows its own
    // "Menyiapkan kartu..." and rejects unknown kinds before this guard runs.
    if (props.streaming || kindOf(props.attrs) !== 'wizard' || rowsOf(props.attrs).length >= MIN_WIZARD_STEPS) {
      return render(props)
    }

    return wizardFallback(props)
  }
}

/**
 * A card the OpenUI path cannot draw still has words. Show them as prose: never
 * the directive syntax, never an empty card.
 */
const openUiProse = (choice: OpenUiChoice): string =>
  [choice.title, choice.options.join(' · ')].filter(Boolean).join(': ')

/**
 * `::openui {title="..." options="Satu|Dua"}` — the same choice data the `ui`
 * card takes, drawn by OpenUI's own components. Off unless the flag is on: with
 * the flag off this directive is never registered, so the host folds it back
 * into the prose it came in as, and the packages are never fetched.
 */
const openUiDirective = (props: TranscriptDirectiveProps): ReactNode => {
  if (props.streaming) {
    return null
  }

  // The switch is off: the directive is the text it was written as, exactly what
  // an unregistered `::openui` would be.
  const off = createElement('p', { 'data-aero-fallback': 'openui' }, props.source)
  const choice = openUiChoiceFromAttrs(props.attrs)

  if (!choice) {
    const title = (props.attrs.title ?? '').trim()

    return title ? createElement('p', { 'data-aero-fallback': 'openui' }, title) : off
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
 * Registered under the one switch (`openuiEnabled`), like every other OpenUI
 * surface: turning OpenUI off turns all of them off.
 */
const intelligentUiDirective = (props: TranscriptDirectiveProps): ReactNode => {
  if (props.streaming) {
    return null
  }

  // The switch is off: the directive's own words, the way an unregistered one reads.
  const off = createElement('p', { 'data-aero-fallback': 'intelligent-ui' }, props.source)

  // `::intelligentui{gallery="layout"}` draws the library's own gallery instead of a
  // single card: the ported programs, unchanged, grouped the way the library groups them.
  const group = (props.attrs.gallery ?? '').trim() as GalleryGroup

  if (group) {
    return createElement(OpenUiGate, { off }, createElement(IntelligentUiGallery, { group }))
  }

  const choice = openUiChoiceFromAttrs(props.attrs)

  if (!choice) {
    const title = (props.attrs.title ?? '').trim()

    return title ? createElement('p', { 'data-aero-fallback': 'intelligent-ui' }, title) : off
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
 * `::ui` drawn by OpenUI when the switch is on, with the baseline card as the
 * fallback: a card the library cannot draw (a kind with no program yet, a chunk
 * that will not load, a program it rejects) still reaches the reader, drawn the
 * way it always was. Streaming stays with the baseline, which owns the
 * "Menyiapkan kartu..." state and the not-yet-a-card text.
 */
const openUiFirst = (render: (props: TranscriptDirectiveProps) => ReactNode) => {
  return (props: TranscriptDirectiveProps): ReactNode => {
    const baseline = render(props)

    if (props.streaming) {
      return baseline
    }

    const built = openUiProgramFor(props.attrs)

    if (!built) {
      return baseline
    }

    // The switch is the gate, not this check: flipping it to Default puts the Aero
    // card back on screen on the spot, without waiting for a reload.
    return createElement(
      OpenUiGate,
      { off: baseline },
      createElement(OpenUiChatSurface, {
        fallback: baseline,
        kind: built.kind,
        lang: built.lang,
        sessionId: props.sessionId
      })
    )
  }
}

/** Wraps the baseline's `ui` directive: the OpenUI path, and a short wizard's prose. */
const withChatCard = (ctx: PluginContext): PluginContext => ({
  ...ctx,
  register: contribution => {
    const data = contribution.data as TranscriptDirectiveContribution | undefined

    if (contribution.area === TRANSCRIPT_DIRECTIVE_AREA && data?.name === 'ui' && typeof data.render === 'function') {
      return ctx.register({ ...contribution, data: { ...data, render: openUiFirst(guardWizard(data.render)) } })
    }

    return ctx.register(contribution)
  },
})

const plugin: HermesPlugin = {
  id: aero.id,
  name: aero.name,
  register(ctx: PluginContext) {
    aero.register(withChatCard(ctx))
    ctx.registerSettingsPage({
      id: 'visual-mode',
      title: 'Visual mode',
      icon: 'symbol-color',
      order: 10,
      render: () => createElement(VisualModeSetting),
    })
    if (openuiEnabled()) {
      ctx.register({
        id: 'aero.openui',
        area: TRANSCRIPT_DIRECTIVE_AREA,
        data: { name: 'openui', render: openUiDirective },
      })
    }
    if (openuiEnabled()) {
      ctx.register({
        id: 'aero.intelligent-ui',
        area: TRANSCRIPT_DIRECTIVE_AREA,
        data: { name: 'intelligentui', render: intelligentUiDirective },
      })
    }
    ctx.register({
      id: 'aero.visual-card',
      area: TRANSCRIPT_DIRECTIVE_AREA,
      data: {
        name: 'visualcard',
        render: (props: TranscriptDirectiveProps) => visualCardRenderer({ ...props, hostState: host?.state }),
      },
    })
    ctx.register({
      id: 'aero.visual-cards',
      area: TRANSCRIPT_DIRECTIVE_AREA,
      data: {
        name: 'visualcards',
        render: (props: TranscriptDirectiveProps) => visualCardsRenderer({ ...props, hostState: host?.state }),
      },
    })
  },
}

export default plugin
export { catalog, normalize } from './aero-baseline.mjs'
