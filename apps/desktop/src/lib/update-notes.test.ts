import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  extractReleaseHighlights,
  fetchUpdateNoteItems,
  latestMergedPrTitles,
  updateNotesSource,
  updateNotesUrl
} from './update-notes'

describe('update notes', () => {
  it('summarizes a release as its highlight headlines, and falls back to the first bullet list', () => {
    const major = [
      '# Hermes Agent v0.22.0',
      '> The Threshold Release.',
      '## ✨ Highlights',
      '- **A first launch that sets itself up** — Open the desktop app ([#1](https://x/pull/1) — @a)',
      '- **Connectors: Hermes works inside your apps** — The agent can now act.',
      '- Plain [linked](https://x) bullet with `code` ([#2](https://x/pull/2))',
      '## ⚠️ Upgrade notes',
      '- **Python 3.14 is the runtime** for managed installs.'
    ].join('\n')

    const patch = [
      '**What this patch ships:**',
      '- **Updates now follow tagged releases.** A source install updates to releases.',
      '- **Reasoning survives resume.** Signed thinking replays.',
      '## Updating',
      '- Desktop app: updates itself.'
    ].join('\n')

    expect(extractReleaseHighlights(major)).toEqual([
      'A first launch that sets itself up',
      'Connectors: Hermes works inside your apps',
      'Plain linked bullet with code'
    ])
    expect(extractReleaseHighlights(patch)).toEqual(['Updates now follow tagged releases', 'Reasoning survives resume'])
    expect(
      extractReleaseHighlights(
        '## Updating\r\n- Docker: pull :stable\r\n## Security Fixes\r\n**Auth**\r\n- Spoofed headers reset limits (#1)'
      )
    ).toEqual(['Spoofed headers reset limits'])
    // The dialog clamps the display; the item keeps its whole text for hover.
    expect(extractReleaseHighlights(`## Highlights\n- **${'word '.repeat(60).trim()}**`)[0]).toHaveLength(299)
  })

  it('links to the update source repository, falling back to the official one', () => {
    expect(updateNotesUrl({ kind: 'prs' }, { repository: 'Abelion512/hermes-4gent' })).toBe(
      'https://github.com/Abelion512/hermes-4gent/commits/main'
    )
    expect(
      updateNotesUrl(
        { kind: 'prs' },
        { repository: 'Abelion512/hermes-4gent', currentSha: 'aaaaaaa1', targetSha: 'bbbbbbb1' }
      )
    ).toBe('https://github.com/Abelion512/hermes-4gent/compare/aaaaaaa1...bbbbbbb1')
    // An unreadable origin leaves the backend without a repository: the official link stands.
    expect(updateNotesUrl({ kind: 'prs' }, {})).toBe('https://github.com/NousResearch/hermes-agent/commits/main')
    // Release notes and their page stay the official ones, whatever the install tracks.
    expect(updateNotesUrl({ kind: 'release', tag: 'v0.22.0' }, { repository: 'Abelion512/hermes-4gent' })).toBe(
      'https://github.com/NousResearch/hermes-agent/releases/tag/v0.22.0'
    )
  })

  it('lists the newest merged PRs, pinned to the update when its commit list is complete', () => {
    const pulls = [
      { title: 'closed unmerged', merged_at: null, merge_commit_sha: 'aaaaaaa1' },
      { title: 'older', merged_at: '2026-10-14T01:00:00Z', merge_commit_sha: 'bbbbbbb1' },
      { title: 'newest', merged_at: '2026-10-14T03:00:00Z', merge_commit_sha: 'ccccccc1' },
      { title: 'installed already', merged_at: '2026-10-13T00:00:00Z', merge_commit_sha: 'ddddddd1' }
    ]

    expect(latestMergedPrTitles(pulls, [], null)).toEqual(['newest', 'older', 'installed already'])
    // Backend rows carry 7-char SHAs; the update holds only these two commits.
    expect(latestMergedPrTitles(pulls, [{ sha: 'ccccccc' }, { sha: 'bbbbbbb' }], 2)).toEqual(['newest', 'older'])
    // An incomplete list (more behind than listed) cannot exclude anything.
    expect(latestMergedPrTitles(pulls, [{ sha: 'ccccccc' }], 300)).toHaveLength(3)

    expect(updateNotesSource({ channel: 'stable', sourceVersion: '0.22.0' })).toEqual({
      kind: 'release',
      tag: 'v0.22.0'
    })
    expect(updateNotesSource({ branch: 'main' })).toEqual({ kind: 'prs' })
    expect(updateNotesSource({ branch: 'my-feature' })).toBeNull()
    expect(updateNotesSource({ branch: 'my-feature', channel: 'main' })).toBeNull()
    expect(updateNotesSource({ channel: 'main' })).toEqual({ kind: 'prs' })
    expect(updateNotesSource({ channel: 'stable', rollback: true, sourceVersion: '0.21.0' })).toBeNull()
  })
})

describe('fetchUpdateNoteItems', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it("reads merged PRs from the install's own repository, and the official one only when it names none", async () => {
    const calls: string[] = []

    vi.stubGlobal('fetch', async (url: string) => {
      calls.push(String(url))

      return {
        json: async () => [
          {
            merge_commit_sha: '218c2b51',
            merged_at: '2026-12-24T03:26:57Z',
            title: 'Reconcile upstream main into the fork'
          }
        ],
        ok: true
      }
    })

    const fork = await fetchUpdateNoteItems(
      { kind: 'prs' },
      { behind: null, commits: [], repository: 'Abelion512/hermes-4gent' }
    )

    expect(calls[0]).toBe(
      'https://api.github.com/repos/Abelion512/hermes-4gent/pulls?state=closed&base=main&sort=updated&direction=desc&per_page=100'
    )
    expect(fork).toEqual(['Reconcile upstream main into the fork'])

    // No repository (an older backend, or an origin that is not a GitHub URL): official, as before.
    await fetchUpdateNoteItems({ kind: 'prs' }, { behind: null, commits: [] })
    expect(calls[1]).toContain('/repos/NousResearch/hermes-agent/pulls')
  })
})
