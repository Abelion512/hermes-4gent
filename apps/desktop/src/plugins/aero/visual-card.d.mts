import type { ReactNode } from 'react'

import type { TranscriptDirectiveProps } from '@hermes/plugin-sdk'

type VisualCardProps = TranscriptDirectiveProps & { hostState?: unknown }

export declare function visualCardRenderer(props: VisualCardProps): ReactNode
export declare function visualCardsRenderer(props: VisualCardProps): ReactNode
