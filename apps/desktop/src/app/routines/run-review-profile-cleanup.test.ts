// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { dropTilesForProfile, migrateTilesForProfile } from '@/store/session-states'

import { rememberReviewed, reviewedDigest, reviewKey } from './run-review'

const job = (id: string, profile: string) => ({ id, profile })

beforeEach(() => window.localStorage.clear())
afterEach(() => window.localStorage.clear())

describe('a saved run review follows its profile', () => {
  it('to its new name on rename', async () => {
    rememberReviewed(reviewKey('local', job('daily', 'work')), 'd1')

    await migrateTilesForProfile('work', 'home')

    expect([
      reviewedDigest(reviewKey('local', job('daily', 'work'))),
      reviewedDigest(reviewKey('local', job('daily', 'home')))
    ]).toEqual([null, 'd1'])
  })

  it('out of storage on delete, leaving other profiles', () => {
    rememberReviewed(reviewKey('local', job('daily', 'work')), 'd1')
    rememberReviewed(reviewKey('local', job('daily', 'keep')), 'd2')

    dropTilesForProfile('work', { connectionId: 'local', profile: 'work' })

    expect([
      reviewedDigest(reviewKey('local', job('daily', 'work'))),
      reviewedDigest(reviewKey('local', job('daily', 'keep')))
    ]).toEqual([null, 'd2'])
  })

  it('not off a remote machine when the same-named local profile is renamed', async () => {
    rememberReviewed(reviewKey('box', job('daily', 'work')), 'd1')

    await migrateTilesForProfile('work', 'home')

    expect(reviewedDigest(reviewKey('box', job('daily', 'work')))).toBe('d1')
  })
})
