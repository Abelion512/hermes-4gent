/**
 * Aero — Intelligent UI. Native transcript cards rendered inline through the
 * plugin transcript-directive area.
 *
 * Ported from the Stellarium plugin (`plugins/aero/desktop/src`) with no
 * behavioural change: the twelve `::ui` kinds and the two visual-card
 * directives render exactly as they do there. The bundled core
 * (`aero-baseline.mjs`) and the card modules (`visual-card.mjs`) are byte-for-byte
 * copies, so this file only re-declares the registration shape the 4gent
 * plugin host expects.
 */
import type { HermesPlugin, PluginContext } from '@hermes/plugin-sdk'
import type { TranscriptDirectiveProps } from '@/lib/transcript-directives'
import { TRANSCRIPT_DIRECTIVE_AREA, host } from '@hermes/plugin-sdk'
import aero from './aero-baseline.mjs'
import { visualCardRenderer, visualCardsRenderer } from './visual-card.mjs'

const plugin: HermesPlugin = {
  id: aero.id,
  name: aero.name,
  register(ctx: PluginContext) {
    aero.register(ctx)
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
