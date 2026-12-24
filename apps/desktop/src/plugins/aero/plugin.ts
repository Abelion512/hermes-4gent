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

import { openUiProgramFor } from '../../openui/openui-chat'
import { OpenUiChatSurface } from '../../openui/openui-chat-surface'
import { OpenUiGate } from '../../openui/openui-surface'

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
    // Aero is parked (see DISABLED_BUNDLED_PLUGINS): it keeps `::ui` and its
    // visual cards for the day it comes back, and no longer claims `::openui`
    // or `::intelligentui`, which are the core's own.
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
