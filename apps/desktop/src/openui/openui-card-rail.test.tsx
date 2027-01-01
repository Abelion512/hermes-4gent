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
 * jsdom lays nothing out, so the row's three geometry numbers are defined on the
 * row element itself and never on `Element.prototype`. The ui project runs every
 * file in one worker with `isolate: false` in shuffled order, so a prototype
 * patch outlives the file that set it: with `scrollLeft` stubbed to answer zero
 * for anything but the row, whichever file ran next read a strip that never
 * moved. `tab-strip-follow.test.tsx` was that file, and this is why it is not.
 */
const row = { clientWidth: 440, scrollLeft: 0, scrollWidth: 692 }
let scrollBy = vi.fn<(options?: ScrollToOptions) => void>()

function measureRow(element: HTMLElement): void {
  Object.defineProperties(element, {
    clientWidth: { configurable: true, get: () => row.clientWidth },
    scrollWidth: { configurable: true, get: () => row.scrollWidth },
    scrollLeft: {
      configurable: true,
      get: () => row.scrollLeft,
      set: (value: number) => {
        row.scrollLeft = value
      }
    },
    // The row moves by the same amount the browser would move it, so the second
    // measurement sees a row that has actually travelled.
    scrollBy: {
      configurable: true,
      value: (options?: ScrollToOptions) => {
        scrollBy(options)
        row.scrollLeft += options?.left ?? 0
      }
    }
  })
}

/** The card row, measured on mount — before `CardRowRails` reads it. */
function Row() {
  return (
    <div
      className="openui-intelligent-grid"
      data-testid="row"
      ref={element => {
        if (element) {
          measureRow(element)
        }
      }}
    />
  )
}

beforeEach(() => {
  row.clientWidth = 440
  row.scrollLeft = 0
  row.scrollWidth = 692
  scrollBy.mockReset()
})

afterEach(() => {
  cleanup()
})

function Harness() {
  const container = createRef<HTMLDivElement>()

  return (
    <div ref={container}>
      <Row />
      <CardRowRails containerRef={container} />
    </div>
  )
}

/** Two overflowing rows in one host: the case where one pair of names was not enough. */
function TwoRowHarness() {
  const container = createRef<HTMLDivElement>()

  return (
    <div ref={container}>
      <Row />
      <Row />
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
        <Row />
        <CardRowRails containerRef={container} />
      </div>
    </div>
  )
}

describe('CardRowRails', () => {
  it('names each row’s chevrons apart when one host holds two rows', () => {
    render(<TwoRowHarness />)

    // Both rows overflow at their start, so each has its own forward chevron. A single row keeps
    // the bare name; two rows would otherwise hand a screen reader the same label twice.
    expect(screen.getByLabelText('Scroll cards right 1')).toBeTruthy()
    expect(screen.getByLabelText('Scroll cards right 2')).toBeTruthy()
    expect(screen.queryByLabelText('Scroll cards right')).toBeNull()

    // The buttons carry the row they belong to, which is what keeps their refs and focus apart.
    expect(screen.getByLabelText('Scroll cards right 1').getAttribute('data-rail-index')).toBe('0')
    expect(screen.getByLabelText('Scroll cards right 2').getAttribute('data-rail-index')).toBe('1')
  })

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

    await waitFor(() => {
      expect(screen.getByLabelText('Scroll cards left')).toBeTruthy()
    })

    screen.getByLabelText('Scroll cards left').click()

    expect(scrollBy).toHaveBeenCalledWith({ behavior: 'smooth', left: -286 })

    await waitFor(() => {
      expect(screen.getByLabelText('Scroll cards right')).toBeTruthy()
    })
  })

  // The ui project shares one worker across files (`isolate: false`), so a patch
  // left on a DOM prototype outlives this file. This is the assertion that keeps
  // the row's geometry on the row: a later file writes an offset and reads it back.
  it('leaves the DOM prototypes untouched for the next file in the worker', () => {
    const { container } = render(<div />)
    const element = container.firstElementChild as HTMLDivElement

    element.scrollLeft = 120

    expect(element.scrollLeft).toBe(120)
    // jsdom has no `scrollBy` on Element and `vitest.setup.ts` only fills
    // `scrollTo`, so a plain `typeof` check reads `undefined` on a clean run and
    // `function` once this file's own stub is left behind. What the guard has to
    // say is that nothing was added to the prototype at all.
    expect(Object.prototype.hasOwnProperty.call(Element.prototype, 'scrollBy')).toBe(false)
  })
})
