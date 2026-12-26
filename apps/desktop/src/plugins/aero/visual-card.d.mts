/**
 * Types for `visual-card.mjs`, the product/place card renderers.
 *
 * Plain JavaScript under `allowJs: false`, so the two renderers get a
 * declaration of what they are handed and what they return: the transcript
 * directive props the plugin passes through, plus the plugin host state the
 * cards read from.
 */
import type { ReactNode } from 'react'

import type { TranscriptDirectiveProps } from '@hermes/plugin-sdk'

/** What both renderers destructure from their argument. */
export interface VisualCardRendererProps extends TranscriptDirectiveProps {
  readonly hostState?: unknown
}

/** One product or place card, or the sentence that refuses an invalid one. */
export declare function visualCardRenderer(props: VisualCardRendererProps): ReactNode

/** Up to five grouped cards in one horizontal strip, or the refusal sentence. */
export declare function visualCardsRenderer(props: VisualCardRendererProps): ReactNode
