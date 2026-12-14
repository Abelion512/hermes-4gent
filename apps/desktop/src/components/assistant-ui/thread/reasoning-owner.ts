import type { ProfileScope } from '@/api/client'
import {
  profileScopeForTranscriptSession,
  resolveActiveTranscriptSession
} from '@/app/contrib/hooks/use-background-sync'
import { sessionMatchesStoredId } from '@/store/session'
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

/**
 * The owner and profile scope a Thinking block should fetch a stored row's reasoning from.
 *
 * `ownerKnown` false means there is no scope: the fetch would go to whichever gateway is active - a
 * 404 at best, another profile's same-id row at worst - and the cache entry would be shared across
 * owners, so the block fails closed instead of guessing. This is resolved on every render rather than
 * memoised on the session ids: a tile that lands without changing them would otherwise leave a cached
 * "no owner" answer behind.
 */
export function resolveReasoningOwner(input: {
  onDemand: boolean
  /** The profile each session list names for this stored id, in the order the resolver reads them. */
  rowProfiles?: readonly (null | string)[]
  runtimeId: null | string | undefined
  storedSessionId: null | string | undefined
  tailProfile: ProfileScope | null
  tileOwnerRoute: { connectionId: string; profile: string; targetProfile?: null | string } | null
}): { ownerKnown: boolean; scope: ProfileScope | undefined } {
  const owner =
    input.onDemand && input.storedSessionId
      ? resolveActiveTranscriptSession(input.storedSessionId, input.runtimeId ?? '')
      : undefined
  // `targetProfile` is the backend profile a route serves when it differs from the desktop-side
  // profile (remote overrides); both scope helpers resolve `targetProfile ?? profile`, so dropping it
  // here would fetch and cache against the wrong backend profile.
  const rowProfile = input.rowProfiles?.find(Boolean) ?? null
  const fromRow = rowProfile ? { profile: rowProfile } : undefined
  const fromTile = input.tileOwnerRoute
    ? {
        connectionId: input.tileOwnerRoute.connectionId,
        profile: input.tileOwnerRoute.targetProfile ?? input.tileOwnerRoute.profile
      }
    : undefined

  return {
    ownerKnown: Boolean(owner) || Boolean(fromTile) || Boolean(input.tailProfile) || Boolean(fromRow),
    scope: owner ? profileScopeForTranscriptSession(owner) : (input.tailProfile ?? fromTile ?? fromRow)
  }
}

/** A session row, as far as owner resolution needs it: the lineage ids plus the profile it names. */
type SessionRowForOwner = Parameters<typeof sessionMatchesStoredId>[0] & { profile?: string }

/**
 * The profile the session row for *this* stored id names, or null.
 *
 * The resolver also reads the session lists, and a list can change in place at the same length - an
 * optimistic row gaining its backend profile stamp, a lineage alias corrected. A size is not a
 * signal for that; the value this slice returns is.
 */

export function rowOwnerProfileFor(
  rows: readonly SessionRowForOwner[],
  storedSessionId: null | string | undefined
): null | string {
  if (!storedSessionId) {
    return null
  }

  return rows.find(session => sessionMatchesStoredId(session, storedSessionId))?.profile ?? null
}
