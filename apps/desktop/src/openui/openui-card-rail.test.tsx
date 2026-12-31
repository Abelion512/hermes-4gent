// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from '@testing-library/react'
import { createRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { CardRowRails } from './openui-card-rail'

/**
 * The chevrons exist for one job: reach the cards a row cannot show.
 *
 * These tests pin the two halves of that job — the row is only given a chevron
 * when it can actually still move, and the chevron's click really scrolls the
 * row. A chevron that renders on a row that fits, or one that renders and does
 * nothing, is the same bug the rail was written to fix, so both are asserted
 * rather than assumed.
 *
 * jsdom lays nothing out, so the row's three geometry numbers are mocked on the
 * prototype and only for the row element. Everything else — the query, the
 * measurement, the click, the re-measure on scroll — is the component's own
 * code path.
 */
const row = { clientWidth: 440, scrollLeft: 0, scrollWidth: 692 }

function isRow(element: HTMLElement): boolean {
  return element.classList.contains('openui-intelligent-grid')
}

beforeEach(() => {
  row.clientWidth = 440
  row.scrollLeft = 0
  row.scrollWidth = 692

  vi.spyOn(Element.prototype, 'clientWidth', 'get').mockImplementation(function (this: Element) {
    return isRow(this as HTMLElement) ? row.clientWidth : 0
  })
  vi.spyOn(Element.prototype, 'scrollWidth', 'get').mockImplementation(function (this: Element) {
    return isRow(this as HTMLElement) ? row.scrollWidth : 0
  })
  vi.spyOn(Element.prototype, 'scrollLeft', 'get').mockImplementation(function (this: Element) {
    return isRow(this as HTMLElement) ? row.scrollLeft : 0
  })
  vi.spyOn(Element.prototype, 'scrollLeft', 'set').mockImplementation(function (this: Element, value: number) {
    if (isRow(this as HTMLElement)) {
      row.scrollLeft = value
    }
  })
  // The row moves by the same amount the browser would move it, so the second
  // measurement sees a row that has actually travelled.
  Element.prototype.scrollBy = vi.fn(function (this: Element, options?: ScrollToOptions) {
    if (isRow(this as HTMLElement)) {
      row.scrollLeft += options?.left ?? 0
    }
  }) as unknown as typeof Element.prototype.scrollBy
})

afterEach(() => {
  cleanup()
  vi.restoreAllMocks()
  delete (Element.prototype as { scrollBy?: unknown }).scrollBy
})

function Harness() {
  const container = createRef<HTMLDivElement>()

  return (
    <div ref={container}>
      <div className="openui-intelligent-grid" data-testid="row" />
      <CardRowRails containerRef={container} />
    </div>
  )
}

function railButtons(): HTMLElement[] {
  return screen.queryAllByLabelText(/^Scroll cards/)
}

/** The transcript the rail lives in, with or without the timeline strip on its right edge. */
function ThreadHarness({ timeline }: { timeline: boolean }) {
  const container = createRef<HTMLDivElement>()

  return (
    <div data-slot="thread">
      {timeline ? <div data-slot="thread-timeline" /> : null}
      <div ref={container}>
        <div className="openui-intelligent-grid" data-testid="row" />
        <CardRowRails containerRef={container} />
      </div>
    </div>
  )
}

describe('CardRowRails', () => {
  it('offers only a forward chevron on a row that overflows at its start', () => {
    render(<Harness />)

    expect(screen.getByLabelText('Scroll cards right')).toBeTruthy()
    expect(screen.queryByLabelText('Scroll cards left')).toBeNull()
  })

  it('draws no chevron at all on a row that fits', () => {
    row.clientWidth = 692

    render(<Harness />)

    expect(railButtons()).toHaveLength(0)
  })

  it('swaps to only a backward chevron once the row reaches its end', () => {
    render(<Harness />)

    row.scrollLeft = 252
    screen.getByTestId('row').dispatchEvent(new Event('scroll'))

    return waitFor(() => {
      expect(screen.getByLabelText('Scroll cards left')).toBeTruthy()
      expect(screen.queryByLabelText('Scroll cards right')).toBeNull()
    })
  })

  it('hands keyboard focus to the other chevron when the active one unmounts', async () => {
    render(<Harness />)

    const forward = screen.getByLabelText('Scroll cards right')
    const doc = forward.ownerDocument

    forward.focus()
    expect(doc.activeElement).toBe(forward)

    // Reach the end: the forward chevron unmounts and the backward one appears.
    row.scrollLeft = 252
    screen.getByTestId('row').dispatchEvent(new Event('scroll'))

    await waitFor(() => expect(screen.getByLabelText('Scroll cards left')).toBeTruthy())
    // The handoff lands on the frame after the chevrons swap, when the new button exists.
    await new Promise(resolve => requestAnimationFrame(() => resolve(null)))
    expect(doc.activeElement).toBe(screen.getByLabelText('Scroll cards left'))
  })

  it('scrolls the row by most of its width when the forward chevron is clicked', async () => {
    render(<Harness />)

    const scrollBy = Element.prototype.scrollBy as unknown as ReturnType<typeof vi.fn>

    screen.getByLabelText('Scroll cards right').click()

    // 65% of the 440px row, floored at 120px.
    expect(scrollBy).toHaveBeenCalledWith({ behavior: 'smooth', left: 286 })
    expect(row.scrollLeft).toBe(286)

    await waitFor(() => {
      expect(screen.getByLabelText('Scroll cards left')).toBeTruthy()
    })
  })

  it('moves the forward chevron in by the timeline strip so the click can reach it', () => {
    render(<ThreadHarness timeline />)

    expect(screen.getByLabelText('Scroll cards right').className).toContain('right-12')
  })

  it('keeps the forward chevron at the row edge when there is no timeline', () => {
    render(<ThreadHarness timeline={false} />)

    expect(screen.getByLabelText('Scroll cards right').className).toContain('right-0')
  })

  it('scrolls back by the same step when the backward chevron is clicked', async () => {
    row.scrollLeft = 252

    render(<Harness />)

    const scrollBy = Element.prototype.scrollBy as unknown as ReturnType<typeof vi.fn>

    await waitFor(() => {
      expect(screen.getByLabelText('Scroll cards left')).toBeTruthy()
    })

    screen.getByLabelText('Scroll cards left').click()

    expect(scrollBy).toHaveBeenCalledWith({ behavior: 'smooth', left: -286 })

    await waitFor(() => {
      expect(screen.getByLabelText('Scroll cards right')).toBeTruthy()
    })
  })
})
