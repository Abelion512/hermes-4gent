
/**
 * The chevrons on a card row that does not fit.
 *
 * A card row is the library's `Grid` (`@openuidev/intelligent-ui-library`): it
 * draws equal columns and owns no control of its own, so a set wider than the
 * transcript column had nothing to reach the cards past its edge.
 * `lang-theme-scope.css` gives a three-card set a readable floor and lets it
 * scroll; this draws the two buttons over it, in the glyph button the chat's own
 * tab strip uses (`components/ui/pane-tab.tsx`), and only while the row can
 * still move.
 */
import { Fragment, type RefObject, useCallback, useEffect, useRef, useState } from 'react'

import { Codicon } from '@/components/ui/codicon'

const ROW = '.openui-intelligent-grid'
const EDGE = 1
const BUTTON =
  'absolute z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-(--ui-surface-background)/15 bg-(--ui-surface-background) text-foreground shadow-lg ring-1 ring-black/10 transition-colors hover:bg-(--ui-control-hover-background) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ui-accent)'
// A soft edge that says the row continues past the visible cards, so the reader
// sees there is more before hunting for the button.
const FADE =
  'pointer-events-none absolute z-10 w-10 bg-gradient-to-l from-(--ui-chat-surface-background) to-transparent'
// The thread's timeline is a 3rem strip pinned over the transcript's right edge, in
// its own layer above the transcript. A forward chevron drawn at the row's edge lands
// inside that strip, so the strip takes the click and the chevron never fires. The
// strip is only there while the timeline is shown; when it is, the chevron moves in
// by its width so the reader's click reaches the button.
const TIMELINE_GUTTER = 'right-12'

type Rail = { buttonTop: number; el: HTMLElement; height: number; left: boolean; right: boolean; top: number }

/** The rows inside `container` that can still scroll, and the edge each one can reach. */
function readRails(container: HTMLElement): Rail[] {
  const base = container.getBoundingClientRect()
  const rails: Rail[] = []

  for (const el of container.querySelectorAll<HTMLElement>(ROW)) {
    const left = el.scrollLeft > EDGE
    const right = el.scrollLeft + el.clientWidth < el.scrollWidth - EDGE

    if (left || right) {
      const rect = el.getBoundingClientRect()

      const top = rect.top - base.top

      // The button sits a third of the way down, over the card's picture rather than
      // over its words: centred, it covered a badge on the card beside it.
      rails.push({ buttonTop: top + Math.round(rect.height * 0.3), el, height: rect.height, left, right, top: top + rect.height / 2 })
    }
  }

  return rails
}

export function CardRowRails({ containerRef }: { containerRef: RefObject<HTMLDivElement | null> }) {
  const [rails, setRails] = useState<Rail[]>([])
  const frame = useRef(0)

  const [gutter, setGutter] = useState(false)

  const measure = useCallback(() => {
    const container = containerRef.current
    const next = container ? readRails(container) : []
    const side = focusedSide.current

    // The side that vanished hands its focus to the other one. Done here, in the measure that
    // decides which chevrons exist, so it runs in the same commit that unmounts the button.
    if (side && (next.some(rail => (side === 'left' ? rail.left : rail.right)) === false)) {
      const otherSide = side === 'left' ? 'right' : 'left'

      if (next.some(rail => (otherSide === 'left' ? rail.left : rail.right))) {
        focusedSide.current = otherSide
        // The button that takes focus does not exist until React has committed the new set, so
        // the focus lands on the next frame rather than inside this callback.
        requestAnimationFrame(() => {
          const el = otherSide === 'left' ? leftRef.current : rightRef.current

          el?.focus()
        })
      }
    }

    setRails(next)
    setGutter(Boolean(container?.closest('[data-slot="thread"]')?.querySelector('[data-slot="thread-timeline"]')))
  }, [containerRef])

  const schedule = useCallback(() => {
    if (frame.current !== 0) {
      return
    }

    frame.current = requestAnimationFrame(() => {
      frame.current = 0
      measure()
    })
  }, [measure])

  // Cancel the queued frame. Kept out of the effect body below so the cleanup
  // reads as a plain call: the lint plugin flags any `ref.current = …` written
  // inside a `useEffect`.
  const stopFrame = useCallback(() => {
    if (frame.current !== 0) {
      cancelAnimationFrame(frame.current)
      frame.current = 0
    }
  }, [])

  useEffect(() => {
    const container = containerRef.current

    if (!container) {
      return
    }

    measure()

    const resize = typeof ResizeObserver === 'function' ? new ResizeObserver(schedule) : null
    resize?.observe(container)

    const mutation = typeof MutationObserver === 'function' ? new MutationObserver(schedule) : null
    mutation?.observe(container, { childList: true, subtree: true })

    return () => {
      stopFrame()

      resize?.disconnect()
      mutation?.disconnect()
    }
  }, [containerRef, measure, schedule, stopFrame])

  useEffect(() => {
    const off = rails.map(rail => {
      rail.el.addEventListener('scroll', schedule, { passive: true })

      return () => rail.el.removeEventListener('scroll', schedule)
    })

    return () => off.forEach(stop => stop())
  }, [rails, schedule])

  // The chevrons swap as the row reaches its ends, and a button that unmounts takes the reader's
  // keyboard focus with it: focus the right chevron, reach the end, and focus is on <body> with the
  // backward chevron right there. The side that vanished hands its focus to the other one.
  const leftRef = useRef<HTMLButtonElement | null>(null)
  const rightRef = useRef<HTMLButtonElement | null>(null)
  const focusedSide = useRef<'left' | 'right' | null>(null)

  const scroll = (el: HTMLElement, direction: -1 | 1) => {
    const step = Math.max(120, Math.round(el.clientWidth * 0.65)) * direction

    if (typeof el.scrollBy === 'function') {
      el.scrollBy({ behavior: 'smooth', left: step })
    } else {
      el.scrollLeft += step
    }

    schedule()
  }

  return (
    <>
      {rails.map((rail, index) => (
        <Fragment key={index}>
          {rail.left ? (
            <button
              aria-label="Scroll cards left"
              className={`${BUTTON} left-0`}
              data-slot="openui-card-rail-left"
              onBlur={() => {
                if (focusedSide.current === 'left') {
                  focusedSide.current = null
                }
              }}
              onClick={() => scroll(rail.el, -1)}
              onFocus={() => {
                focusedSide.current = 'left'
              }}
              ref={leftRef}
              style={{ top: rail.buttonTop }}
              type="button"
            >
              <Codicon aria-hidden name="chevron-left" size="0.75rem" />
            </button>
          ) : null}
          {rail.right ? (
            <span
              aria-hidden
              className={FADE}
              data-slot="openui-card-rail-fade"
              style={{ height: rail.height, top: rail.top - rail.height / 2 }}
            />
          ) : null}
          {rail.right ? (
            <button
              aria-label="Scroll cards right"
              className={`${BUTTON} ${gutter ? TIMELINE_GUTTER : 'right-0'}`}
              data-slot="openui-card-rail-right"
              onBlur={() => {
                if (focusedSide.current === 'right') {
                  focusedSide.current = null
                }
              }}
              onClick={() => scroll(rail.el, 1)}
              onFocus={() => {
                focusedSide.current = 'right'
              }}
              ref={rightRef}
              style={{ top: rail.buttonTop }}
              type="button"
            >
              <Codicon aria-hidden name="chevron-right" size="0.75rem" />
            </button>
          ) : null}
        </Fragment>
      ))}
    </>
  )
}
