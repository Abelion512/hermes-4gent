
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
import { Fragment, type RefObject, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'

const ROW = '.openui-intelligent-grid'
/** Set on every card row this component manages. The CSS that gives a three-card row
 *  its floor and hides its scrollbar is written against this attribute, because this
 *  directory may not style a library element (`intelligent-ui-boundary.test.ts`). */
const ROW_ATTR = 'data-iui-rail-row'
const EDGE = 1
const BUTTON =
  'absolute z-10 grid size-9 -translate-y-1/2 place-items-center rounded-full border border-(--ui-surface-background)/15 bg-(--ui-surface-background) text-foreground shadow-lg ring-1 ring-black/10 transition-colors hover:bg-(--ui-control-hover-background) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ui-accent)'
// A soft edge that says the row continues past the visible cards, so the reader
// sees there is more before hunting for the button.
const FADE =
  'pointer-events-none absolute right-0 z-10 w-10 bg-gradient-to-l from-(--ui-chat-surface-background) to-transparent'
// The thread's timeline is a 3rem strip pinned over the transcript's right edge, in
// its own layer above the transcript. A forward chevron drawn at the row's edge lands
// inside that strip, so the strip takes the click and the chevron never fires. The
// strip is only there while the timeline is shown; when it is, the chevron moves in
// by its width so the reader's click reaches the button.
const TIMELINE_GUTTER = 'right-12'

/**
 * The chevron, drawn here instead of imported.
 *
 * `@/components/ui/codicon` is the Hermes render path, and this directory may not reach into it
 * (`intelligent-ui-boundary.test.ts`). These are the codicon package's own 16x16 paths for
 * `chevron-left` / `chevron-right`, so the button keeps the glyph the tab strip uses, in the same
 * 12px box and at the same weight.
 */
const CHEVRON = {
  left:
    'M9.14601 3.14623L4.64601 7.64623C4.45101 7.84123 4.45101 8.15823 4.64601 8.35323L9.14601 12.8532C9.34101 13.0482 9.65801 13.0482 9.85301 12.8532C10.048 12.6582 10.048 12.3412 9.85301 12.1462L5.70701 8.00023L9.85301 3.85423C10.048 3.65923 10.048 3.34223 9.85301 3.14723C9.65801 2.95223 9.34101 2.95223 9.14601 3.14723V3.14623Z',
  right:
    'M6.14601 3.14579C5.95101 3.34079 5.95101 3.65779 6.14601 3.85279L10.292 7.99879L6.14601 12.1448C5.95101 12.3398 5.95101 12.6568 6.14601 12.8518C6.34101 13.0468 6.65801 13.0468 6.85301 12.8518L11.353 8.35179C11.548 8.15679 11.548 7.83979 11.353 7.64478L6.85301 3.14479C6.65801 2.94979 6.34101 2.95079 6.14601 3.14579Z'
} as const

function Chevron({ direction }: { direction: 'left' | 'right' }) {
  return (
    <svg aria-hidden className="size-3" fill="currentColor" viewBox="0 0 16 16">
      <path d={CHEVRON[direction]} />
    </svg>
  )
}

type Rail = { buttonTop: number; el: HTMLElement; height: number; left: boolean; right: boolean; top: number }

/** The rows inside `container` that can still scroll, and the edge each one can reach. */
function readRails(container: HTMLElement): Rail[] {
  const base = container.getBoundingClientRect()
  const rails: Rail[] = []

  for (const el of container.querySelectorAll<HTMLElement>(ROW)) {
    el.setAttribute(ROW_ATTR, '')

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
    // The side that vanished hands its focus to the other one, row by row. Done here, in the
    // measure that decides which chevrons exist, so it runs in the same commit that unmounts the
    // button. State for a row that is gone goes with it.
    const live = new Set(next.map(rail => rail.el))

    for (const el of [...focused.current.keys()]) {
      if (!live.has(el)) {
        focused.current.delete(el)
        buttons.current.delete(el)
      }
    }

    for (const rail of next) {
      const side = focused.current.get(rail.el)

      if (!side || (side === 'left' ? rail.left : rail.right)) {
        continue
      }

      const otherSide = side === 'left' ? 'right' : 'left'

      if (otherSide === 'left' ? rail.left : rail.right) {
        focused.current.set(rail.el, otherSide)
        // The button that takes focus does not exist until React has committed the new set, so
        // the focus lands on the next frame rather than inside this callback.
        requestAnimationFrame(() => {
          buttons.current.get(rail.el)?.[otherSide]?.focus()
        })
      } else {
        focused.current.delete(rail.el)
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

  // The first measure runs before the browser paints. It is what puts `data-iui-rail-row` on the rows
  // and gives a three-card row its floor, so the frame the reader sees is already the settled one:
  // measured after paint, the row sat at its natural width for one frame and then jumped to 220px.
  useLayoutEffect(() => {
    measure()
  }, [measure])

  useEffect(() => {
    const container = containerRef.current

    if (!container) {
      return
    }

    // Measured again here, after the refs and the first paint are certainly done: the layout pass
    // above is the one that keeps the floor off the first frame, and this one is what makes the
    // chevrons appear when the container was not attached yet at layout time (a ref the parent
    // attaches in the same commit, a test harness that renders the row beside the rails).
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
  //
  // One host can hold several rows, so the buttons and the focused side are kept per row. Keyed by
  // the row element itself, not by its position: when a row stops overflowing the rows after it
  // move up an index, and state keyed by position would follow the wrong row.
  const buttons = useRef(
    new Map<HTMLElement, { left?: HTMLButtonElement | null; right?: HTMLButtonElement | null }>()
  )
  const focused = useRef(new Map<HTMLElement, 'left' | 'right'>())

  // A host with two overflowing rows used to hand both pairs the same two names, so a screen
  // reader heard `Scroll cards right` twice with no way to tell which row a button moved. The
  // label names its row only when there is more than one, so a single row keeps the old name.
  const label = (side: 'left' | 'right', index: number) =>
    rails.length > 1 ? `Scroll cards ${side} ${index + 1}` : `Scroll cards ${side}`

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
              aria-label={label('left', index)}
              className={`${BUTTON} left-0`}
              data-rail-index={index}
              data-slot="openui-card-rail-left"
              onBlur={() => {
                if (focused.current.get(rail.el) === 'left') {
                  focused.current.delete(rail.el)
                }
              }}
              onClick={() => scroll(rail.el, -1)}
              onFocus={() => {
                focused.current.set(rail.el, 'left')
              }}
              ref={element => {
                buttons.current.set(rail.el, { ...(buttons.current.get(rail.el) ?? {}), left: element })
              }}
              style={{ top: rail.buttonTop }}
              type="button"
            >
              <Chevron direction="left" />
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
              aria-label={label('right', index)}
              className={`${BUTTON} ${gutter ? TIMELINE_GUTTER : 'right-0'}`}
              data-rail-index={index}
              data-slot="openui-card-rail-right"
              onBlur={() => {
                if (focused.current.get(rail.el) === 'right') {
                  focused.current.delete(rail.el)
                }
              }}
              onClick={() => scroll(rail.el, 1)}
              onFocus={() => {
                focused.current.set(rail.el, 'right')
              }}
              ref={element => {
                buttons.current.set(rail.el, { ...(buttons.current.get(rail.el) ?? {}), right: element })
              }}
              style={{ top: rail.buttonTop }}
              type="button"
            >
              <Chevron direction="right" />
            </button>
          ) : null}
        </Fragment>
      ))}
    </>
  )
}
