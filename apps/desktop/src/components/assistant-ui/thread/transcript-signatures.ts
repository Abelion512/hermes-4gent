import { useAuiState } from '@assistant-ui/react'

import { messageHeightEntry, messagePaintWeight } from '@/lib/render-weight'

import { responseMessageRole } from './response-group'

/**
 * The signatures the transcript is keyed on, kept out of `list.tsx` so that file stays inside
 * its line cap. Same three reads, same order, no behaviour of their own.
 */
export function useTranscriptSignatures(): {
  heightSignature: string
  structuralSignature: string
  weightSignature: string
} {
// TWO signatures, deliberately split. The STRUCTURAL one (ids/roles/count)
// changes only when messages are added/removed/swapped — it keys the error
// boundaries and the row identity. The WEIGHT one (parts + character cost)
// ticks while a streaming turn appends content — it feeds only the render
// budget. Folding weights into the structural key handed every boundary a
// new resetKey per appended part, which reconciled every turn's subtree on
// every tick (measured: 540 wasted Block renders per explain() sample with
// two threads streaming).
const structuralSignature = useAuiState(s =>
  s.thread.messages.map((message, index) => `${index}:${message.id}:${responseMessageRole(message)}`).join('\n')
)

const weightSignature = useAuiState(s =>
  s.thread.messages.map(message => messagePaintWeight(message.content)).join(',')
)
const heightSignature = useAuiState(s =>
  s.thread.messages.map(message => messageHeightEntry(message.content)).join(',')
)

  return { heightSignature, structuralSignature, weightSignature }
}
