import type { SessionTile } from '@/store/session-states'
import type { TranscriptTailState } from '@/store/transcript-tail'

/**
 * The two asynchronous sources that name a transcript's owner, narrowed to one session.
 *
 * The Thinking block has to know which owner a stored transcript came from before it fetches that
 * row's reasoning, and both sources land after the block first renders. These selectors are the
 * subscription slices for that: they return a stable value for one session, so an unrelated
 * session's tile or tail update does not re-render every reasoning group in the transcript.
 */

/** The owner route the tile for *this* stored/runtime pair carries, or null. */
export function tileOwnerRouteFor(
  tiles: readonly SessionTile[],
  storedSessionId: null | string | undefined,
  runtimeId: null | string | undefined
) {
  if (!storedSessionId || !runtimeId) {
    return null
  }

  const tile = tiles.find(
    candidate => candidate.storedSessionId === storedSessionId && candidate.runtimeId === runtimeId
  )

  return tile?.ownerRoute ?? null
}

/** The profile the transcript tail for this stored session was read from, or null. */
export function tailProfileFor(
  tails: Record<string, TranscriptTailState>,
  storedSessionId: null | string | undefined
) {
  if (!storedSessionId) {
    return null
  }

  return tails[storedSessionId]?.profile ?? null
}
