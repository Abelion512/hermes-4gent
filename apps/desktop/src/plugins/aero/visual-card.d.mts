import type { ReactNode } from 'react'
import type { TranscriptDirectiveProps } from '@/lib/transcript-directives'

type VisualCardProps = TranscriptDirectiveProps & { hostState?: unknown }

export declare function visualCardRenderer(props: VisualCardProps): ReactNode
export declare function visualCardsRenderer(props: VisualCardProps): ReactNode
