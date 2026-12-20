import { expect, it } from 'vitest'

import type { DesktopUpdateStatus } from '@/global'

import { keepLastGoodList, lostChangelogList } from './keep-last-changelog'

const commit = (summary: string): NonNullable<DesktopUpdateStatus['commits']>[number] => ({
  at: 1_765_320_000,
  author: 'Abelion512',
  sha: 'a'.repeat(40),
  summary
})

const read = (commits: string[]): DesktopUpdateStatus => ({
  behind: commits.length,
  commits: commits.map(commit),
  fetchedAt: 1_000,
  supported: true,
  updateAvailable: true
})

/** What `/api/hermes/update/check` answers when the GitHub compare could not be read. */
const compareFailed = (): DesktopUpdateStatus => ({
  behind: null,
  behindReason: 'compare-failed',
  commits: [],
  fetchedAt: 2_000,
  supported: true,
  updateAvailable: true
})

it('keeps the last list it read when the new check could not read one', () => {
  const kept = keepLastGoodList(read(['feat: a card', 'fix: a row']), compareFailed())

  expect(kept.commits?.map(row => row.summary)).toEqual(['feat: a card', 'fix: a row'])
  expect(kept.behind).toBe(2)
  expect(kept.behindReason).toBe('compare-failed')
  expect(kept.listFailedAt).toBe(2_000)
  expect(kept.listReadAt).toBe(1_000)
})

it('replaces the list when the new check did read one', () => {
  const next = read(['fix: only this one'])

  expect(keepLastGoodList(read(['feat: a card', 'fix: a row']), next)).toBe(next)
})

it('keeps nothing when there was no earlier success to keep', () => {
  const failed = compareFailed()

  expect(keepLastGoodList(null, failed)).toBe(failed)
  expect(keepLastGoodList({ ...read([]), error: 'check-failed' }, failed)).toBe(failed)
})

it('does not treat a known count with no surviving rows as a failure', () => {
  const empty = { ...read([]), commits: [] as DesktopUpdateStatus['commits'] }

  expect(lostChangelogList(empty)).toBe(false)
  expect(keepLastGoodList(read(['feat: a card']), empty)).toBe(empty)
})

it('treats a named reason with no rows as a failed read, whatever the count says', () => {
  expect(lostChangelogList(compareFailed())).toBe(true)
  expect(lostChangelogList({ ...read(['feat: a card']), behindReason: 'repository-unresolved' })).toBe(false)
})
