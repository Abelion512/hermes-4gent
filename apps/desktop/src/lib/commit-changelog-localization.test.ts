import { describe, expect, it } from 'vitest'

import { buildCommitChangelog } from './commit-changelog'

describe('changelog display copy', () => {
  it('overrides labels without changing grouping, ordering or authored subjects', () => {
    const commits = ['feat: A', 'fix: B', 'perf: C', 'refactor: D', 'misc: E'].map(summary => ({ summary }))
    const labels = { new: '新增', fixed: '修复', faster: '更快', improved: '改进', other: '其他改进' }
    const defaults = buildCommitChangelog(commits, { maxGroups: 5 })
    const localized = buildCommitChangelog(commits, { maxGroups: 5, labels })
    expect(localized).toEqual(defaults.map(group => ({ ...group, label: labels[group.id] })))
    const partial = buildCommitChangelog(commits, { maxGroups: 5, labels: { new: labels.new } })
    expect(partial).toEqual(defaults.map(group => ({ ...group, label: group.id === 'new' ? labels.new : group.label })))
  })

  it('builds no rows when no user-facing commit remains, whatever copy the caller localizes', () => {
    for (const commits of [undefined, [], [{ summary: 'chore: internal' }]]) {
      expect(buildCommitChangelog(commits, { labels: { other: '其他改进' } })).toEqual([])
    }

    expect(buildCommitChangelog([{ summary: 'fix: real change' }], { labels: { other: '其他改进' } })[0].items).toEqual(
      ['Real change']
    )
  })
})
