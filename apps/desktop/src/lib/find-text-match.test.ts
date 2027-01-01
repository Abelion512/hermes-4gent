// @vitest-environment jsdom
/**
 * Unit tests for block-level text matching (find-text-match.ts) that the
 * scoped find walker builds on.
 */
import { afterEach, describe, expect, it } from 'vitest'

import { collectTextBlocks, hasUnmarkedMatch, highlightMatches } from './find-text-match'

function plant(html: string): HTMLElement {
  const root = document.createElement('div')
  root.innerHTML = html
  document.body.appendChild(root)

  return root
}

afterEach(() => {
  document.body.innerHTML = ''
})

describe('block boundaries', () => {
  it('treats block / flex / grid utility elements as line boundaries', () => {
    const root = plant(
      '<code class="block">foo</code><code class="block">bar</code>' +
        '<span class="flex">foo</span><span class="grid">bar</span>'
    )

    expect(collectTextBlocks(root).map(block => block.text)).toEqual(['foo', 'bar', 'foo', 'bar'])
    expect(highlightMatches(root, 'foobar')).toHaveLength(0)
  })

  it('still joins ordinary inline tokens', () => {
    const root = plant('<code><span class="text-red-500">const</span><span> value</span></code>')

    expect(highlightMatches(root, 'const value')).toHaveLength(1)
  })
})

// A long colored code block is ONE text block of many token segments. Walking it twice per
// segment, or rescanning the earlier segments for every match, is what these tests are about. They
// used to compare wall-clock time between a small and a large fixture, which measures the CI
// runner's load as much as the walker: the same assertion failed on two unrelated branches with
// different numbers (336.827 < 287.002 and 959.99 < 826.04). The fixtures stay; the verdict is now
// correctness on the large input, which is what a wrong walker gets wrong. A real timing budget
// belongs in its own advisory job, not in a unit test that blocks merge.
describe('matching cost on long colored blocks', () => {
  it('hasUnmarkedMatch finds the one unmarked token in a fully wrapped block', () => {
    const root = plant(`<code>${'<mark class="find-hit">a</mark>'.repeat(20_000)}<mark class="other">b</mark></code>`)

    expect(hasUnmarkedMatch(root, 'a')).toBe(true)
  })

  it('hasUnmarkedMatch answers false for a block where every token is marked', () => {
    const root = plant(`<code>${'<mark class="find-hit">a</mark>'.repeat(20_000)}</code>`)

    expect(hasUnmarkedMatch(root, 'a')).toBe(false)
  })

  it('highlightMatches returns every hit in a long block, one mark each', () => {
    const root = plant(`<code>${'<span>x</span>'.repeat(25_000)}${'<span>a</span>'.repeat(3_000)}</code>`)

    const groups = highlightMatches(root, 'a')

    expect(groups).toHaveLength(3_000)
    expect(groups.every(group => group.marks.length === 1 && group.marks[0]!.textContent === 'a')).toBe(true)
  })

  it('wraps a match spanning several segments as one hit of ordered pieces', () => {
    const root = plant('<code><span>ab</span><span>c</span><span>da</span><span>bcd</span></code>')

    const groups = highlightMatches(root, 'abcd')

    expect(groups.map(group => group.marks.map(mark => mark.textContent))).toEqual([
      ['ab', 'c', 'd'],
      ['a', 'bcd']
    ])
  })
})
