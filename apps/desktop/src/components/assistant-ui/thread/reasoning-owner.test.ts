import { beforeEach, describe, expect, it } from 'vitest'

import { $sessionTiles } from '@/store/session-states'
import type { SessionTile } from '@/store/session-states'
import type { TranscriptTailState } from '@/store/transcript-tail'

import { resolveReasoningOwner, rowOwnerProfileFor, tailProfileFor, tileOwnerRouteFor } from './reasoning-owner'

const tile = (fields: Partial<SessionTile>): SessionTile =>
  ({ runtimeId: 'runtime-1', storedSessionId: 'stored-1', ...fields }) as SessionTile

describe('reasoning owner slices', () => {
  it('returns the owner route of this session tile only', () => {
    // Two sessions with the same row ids live side by side: the slice must not hand back the other
    // session's owner, or the fetch would read the row from the wrong backend.
    const tiles = [
      tile({ ownerRoute: { connectionId: 'conn-a', profile: 'work' } as never, storedSessionId: 'stored-1' }),
      tile({
        ownerRoute: { connectionId: 'conn-b', profile: 'home' } as never,
        runtimeId: 'runtime-2',
        storedSessionId: 'stored-2'
      })
    ]

    expect(tileOwnerRouteFor(tiles, 'stored-1', 'runtime-1')).toEqual({ connectionId: 'conn-a', profile: 'work' })
    expect(tileOwnerRouteFor(tiles, 'stored-2', 'runtime-2')).toEqual({ connectionId: 'conn-b', profile: 'home' })
  })

  it('returns null when no tile matches, so the block fails closed', () => {
    const tiles = [tile({ ownerRoute: { connectionId: 'conn-a', profile: 'work' } as never })]

    expect(tileOwnerRouteFor(tiles, 'stored-1', 'runtime-2')).toBeNull()
    expect(tileOwnerRouteFor(tiles, 'stored-9', 'runtime-1')).toBeNull()
    expect(tileOwnerRouteFor(tiles, null, 'runtime-1')).toBeNull()
    expect(tileOwnerRouteFor(tiles, 'stored-1', undefined)).toBeNull()
  })

  it('keeps the same reference while nothing about this session changes', () => {
    // The slice feeds a store selector: a new object on every read would re-render every reasoning
    // group whenever any session's tile changed.
    const ownerRoute = { connectionId: 'conn-a', profile: 'work' } as never
    const tiles = [tile({ ownerRoute }), tile({ runtimeId: 'runtime-2', storedSessionId: 'stored-2' })]

    expect(tileOwnerRouteFor(tiles, 'stored-1', 'runtime-1')).toBe(tileOwnerRouteFor([...tiles], 'stored-1', 'runtime-1'))
  })

  it('returns the tail profile for this stored session only', () => {
    const tails = {
      'stored-1': { profile: { connectionId: 'conn-a', profile: 'work' } } as TranscriptTailState,
      'stored-2': { profile: { connectionId: 'conn-b', profile: 'home' } } as TranscriptTailState
    }

    expect(tailProfileFor(tails, 'stored-1')).toEqual({ connectionId: 'conn-a', profile: 'work' })
    expect(tailProfileFor(tails, 'stored-2')).toEqual({ connectionId: 'conn-b', profile: 'home' })
    expect(tailProfileFor(tails, 'stored-3')).toBeNull()
    expect(tailProfileFor(tails, null)).toBeNull()
  })
})

describe('resolveReasoningOwner', () => {
  beforeEach(() => {
    $sessionTiles.set([])
  })

  it('fails closed with no owner source, so the block does not fetch', () => {
    expect(
      resolveReasoningOwner({
        onDemand: true,
        runtimeId: 'runtime-1',
        storedSessionId: 'stored-1',
        tailProfile: null,
        tileOwnerRoute: null
      })
    ).toEqual({ ownerKnown: false, scope: undefined })
  })

  it('takes the owner route the session tile carries', () => {
    $sessionTiles.set([
      {
        ownerRoute: { connectionId: 'conn-a', profile: 'work' },
        runtimeId: 'runtime-1',
        storedSessionId: 'stored-1'
      } as never
    ])

    expect(
      resolveReasoningOwner({
        onDemand: true,
        runtimeId: 'runtime-1',
        storedSessionId: 'stored-1',
        tailProfile: null,
        tileOwnerRoute: { connectionId: 'conn-a', profile: 'work' }
      })
    ).toEqual({ ownerKnown: true, scope: { connectionId: 'conn-a', profile: 'work' } })
  })

  it('falls back to the transcript tail profile when no tile names the owner', () => {
    expect(
      resolveReasoningOwner({
        onDemand: true,
        runtimeId: 'runtime-1',
        storedSessionId: 'stored-1',
        tailProfile: { connectionId: 'conn-b', profile: 'home' },
        tileOwnerRoute: null
      })
    ).toEqual({ ownerKnown: true, scope: { connectionId: 'conn-b', profile: 'home' } })
  })

  it('keeps the tile route target profile, so the fetch names the backend profile it serves', () => {
    // A remote override carries `targetProfile`; both scope helpers resolve `targetProfile ?? profile`,
    // so dropping it here would fetch and cache against the desktop-side profile instead.
    expect(
      resolveReasoningOwner({
        onDemand: true,
        runtimeId: 'runtime-1',
        storedSessionId: 'stored-1',
        tailProfile: null,
        tileOwnerRoute: { connectionId: 'conn-a', profile: 'work', targetProfile: 'work-remote' }
      })
    ).toEqual({ ownerKnown: true, scope: { connectionId: 'conn-a', profile: 'work-remote' } })
  })

  it('takes the profile the session row names, so an in-place row change still resolves', () => {
    // A list can change in place at the same length (an optimistic row gaining its profile stamp), so
    // the slice returns the value, not the size.
    expect(
      resolveReasoningOwner({
        onDemand: true,
        rowProfiles: [null, 'work'],
        runtimeId: 'runtime-1',
        storedSessionId: 'stored-1',
        tailProfile: null,
        tileOwnerRoute: null
      })
    ).toEqual({ ownerKnown: true, scope: { profile: 'work' } })
  })
})

describe('rowOwnerProfileFor', () => {
  it('reads the profile of the row for this stored id, and nothing else', () => {
    const rows = [
      { id: 'stored-2', profile: 'work' },
      { id: 'stored-1', profile: 'home' }
    ] as never

    expect(rowOwnerProfileFor(rows, 'stored-1')).toBe('home')
    expect(rowOwnerProfileFor(rows, 'stored-9')).toBeNull()
    expect(rowOwnerProfileFor(rows, null)).toBeNull()
  })

  it('follows the lineage aliases the matcher uses, not just the exact id', () => {
    // A lineage alias being corrected is one of the in-place changes a size signal missed, so the
    // slice has to resolve through the same matcher as the resolver.
    const rows = [
      // The tip was renamed: only the lineage root alias can match this row.
      { _lineage_root_id: 'root-1', id: 'renamed-tip-1', profile: 'work' },
      { _lineage_ids: ['old-1'], id: 'renamed-1', profile: 'home' }
    ] as never

    expect(rowOwnerProfileFor(rows, 'root-1')).toBe('work')
    expect(rowOwnerProfileFor(rows, 'renamed-tip-1')).toBe('work')
    expect(rowOwnerProfileFor(rows, 'old-1')).toBe('home')
    expect(rowOwnerProfileFor(rows, 'missing')).toBeNull()
  })
})
