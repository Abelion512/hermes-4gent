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
// every segment per match is matches x segments; these sizes make that cost
// measurable. The budgets here are RELATIVE: each shape is timed at two sizes and
// compared as a ratio, so a slow runner moves both numbers together and the
// guard never measures the machine. Doubling both dimensions doubles the work
// for a forward-only cursor and quadruples it for a per-match rescan.
const NOISE_FLOOR_MS = 5
const DOUBLING_SLACK = 3

/** The faster of two samples: the first pass pays JIT and DOM-shape costs that
 *  are not what these tests measure, and a single sample can catch a GC pause.
 *  Building and clearing the fixture stays outside the clock. */
function fastest(timeOnce: () => number): number {
  return Math.min(timeOnce(), timeOnce())
}

describe('matching cost on long colored blocks', () => {
  it('hasUnmarkedMatch walks a fully wrapped block once', () => {
    const elapsed = (tokens: number): number =>
      fastest(() => {
        const root = plant(`<code>${'<mark class="find-hit">a</mark>'.repeat(tokens)}</code>`)

        const started = performance.now()
        const unmarked = hasUnmarkedMatch(root, 'a')
        const ms = performance.now() - started

        document.body.innerHTML = ''
        expect(unmarked).toBe(false)

        return ms
      })

    const small = elapsed(10_000)
    const large = elapsed(20_000)

    expect(large).toBeLessThan(Math.max(small, NOISE_FLOOR_MS) * DOUBLING_SLACK)
  })

  it('highlightMatches does not rescan earlier segments for each match', () => {
    const elapsed = (filler: number, hits: number): number =>
      fastest(() => {
        const root = plant(`<code>${'<span>x</span>'.repeat(filler)}${'<span>a</span>'.repeat(hits)}</code>`)

        const started = performance.now()
        highlightMatches(root, 'a')
        const ms = performance.now() - started

        document.body.innerHTML = ''

        return ms
      })

    const small = elapsed(25_000, 3_000)
    const large = elapsed(50_000, 6_000)

    expect(large).toBeLessThan(Math.max(small, NOISE_FLOOR_MS) * DOUBLING_SLACK)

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
