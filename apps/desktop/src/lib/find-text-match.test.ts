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

// A long colored code block is ONE text block of many token segments. Walking
// every segment per match is matches × segments; these sizes make that cost
// seconds while the forward-only cursor stays far below the budget.
// The ratio ceiling below is measured, not guessed: 12,000 matches cost 2.1x the same tree with
// 12 matches, while rescanning per match would cost ~1000x. Anything under this ceiling is a
// forward-only walk on any machine.
const PERF_RATIO_CEILING = 25

describe('matching cost on long colored blocks', () => {
  it('hasUnmarkedMatch walks a fully wrapped block once', () => {
    const tokens = 40_000
    const root = plant(`<code>${'<mark class="find-hit">a</mark>'.repeat(tokens)}</code>`)

    const started = performance.now()
    const unmarked = hasUnmarkedMatch(root, 'a')
    const elapsed = performance.now() - started

    expect(unmarked).toBe(false)
    expect(elapsed).toBeLessThan(1500)
  })

  it('highlightMatches does not rescan earlier segments for each match', () => {
    const filler = 100_000
    const hits = 12_000
    // A fixed wall-clock budget cannot hold on a shared runner: this case measured 778 ms here
    // and 2966 ms on CI's 4-vCPU runner. What the test is for is the shape of the cost, so the
    // same tree with 12 hits instead of 12,000 is timed in the same run: a forward-only walk
    // costs about the same either way (2.1x measured here), while rescanning earlier segments
    // per match costs ~1000x. The runner cancels out; only the match count differs.
    const measure = (hitCount: number): { elapsed: number; groups: ReturnType<typeof highlightMatches> } => {
      const html = `<code>${'<span>x</span>'.repeat(filler)}${'<span>a</span>'.repeat(hitCount)}${'<span>x</span>'.repeat(hits - hitCount)}</code>`
      let elapsed = Number.POSITIVE_INFINITY
      let groups: ReturnType<typeof highlightMatches> = []

      for (let run = 0; run < 3; run += 1) {
        const root = plant(html)
        const started = performance.now()

        groups = highlightMatches(root, 'a')
        elapsed = Math.min(elapsed, performance.now() - started)
        root.remove()
      }

      return { elapsed, groups }
    }

    const heavy = measure(hits)
    const light = measure(12)

    expect(heavy.groups).toHaveLength(hits)
    expect(heavy.groups.every(group => group.marks.length === 1 && group.marks[0]!.textContent === 'a')).toBe(true)
    expect(light.groups).toHaveLength(12)
    expect(heavy.elapsed / Math.max(light.elapsed, 1)).toBeLessThan(PERF_RATIO_CEILING)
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
