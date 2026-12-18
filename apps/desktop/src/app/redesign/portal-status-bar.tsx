import './portal-status-bar.css'

import {
  closestCenter,
  DndContext,
  type DragEndEvent,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors
} from '@dnd-kit/core'
import {
  arrayMove,
  horizontalListSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable
} from '@dnd-kit/sortable'
import { useStore } from '@nanostores/react'
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef } from 'react'
import { createPortal } from 'react-dom'
import { useNavigate } from 'react-router'

import { useApprovalOwnerSync, useFocusedApprovalOwner } from '@/app/shell/approval-owner'
import {
  STATUSBAR_WAITING,
  StatusbarControls,
  StatusbarDragHostContext,
  type StatusbarItem,
  StatusbarItemView,
  StatusbarVisibilityRows
} from '@/app/shell/statusbar-controls'
import { HermesStatusStrip } from '@/components/hermes-status-strip'
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger } from '@/components/ui/context-menu'
import { Tip, TipKeybindLabel } from '@/components/ui/tooltip'
import { ESCAPE_PRIORITY, pushEscapeLayer } from '@/lib/escape-layers'
import { $gateway } from '@/store/gateway'
import { $showsAdvancedChrome } from '@/store/interface-mode'
import { $portalStatusBarOpen, setPortalStatusBarOpen } from '@/store/portal-status-bar'
import { $gatewayState } from '@/store/session'
import { $portalShell } from '@/store/shell-variant'
import {
  $statusbarHiddenIds,
  $statusbarOrder,
  isStatusbarOrderDefault,
  moveStatusbarItems,
  orderStatusbarIds,
  resetStatusbarOrder
} from '@/store/statusbar-prefs'

import { usePortalStatusBarCopy } from './portal-status-bar-copy'
import { useBarHiddenByViewport, useStatusBarHostsReadouts } from './status-bar-presence'

/** The classic statusbar's live readouts that belong on the redesign's bar, in bar order:
 *  workspace first, then turn/cache/usage/resource readouts, then approval mode. */
const CHAT_STATUS_IDS: readonly string[] = [
  'workspace-cwd',
  'running-timer',
  'context-usage',
  'cache-hit-rate',
  'prompt-cache',
  'tokens-per-second',
  'session-timer',
  'plan-usage',
  'system-resources',
  'approval-mode'
]

/** The update pills close the bar, after plugin chips, as on the classic bar: a waiting update has
 *  to be in sight, not two clicks into the Settings menu. */
const TRAILING_STATUS_IDS: readonly string[] = ['version-client', 'version-backend']

/** Items the redesign's own chrome already carries: the popover's header opens the Command Center,
 *  the tool rail the terminal, and the popover's first card is the gateway's health. */
const CARRIED_BY_CHROME = new Set(['command-center', 'gateway-health', 'terminal'])

/** The frame makes room for the open bar off this attribute (portal-status-bar.css). */
const OPEN_ATTRIBUTE = 'data-portal-status-bar'

/** The classic approval pill fetches its mode from the statusbar surface, which the redesign only
 *  mounts while the bar is open. Read it here while the bar is collapsed, so the System popover's
 *  pill never sits on its optimistic default. */
function useCollapsedApprovalModeSync(portal: boolean, barOpen: boolean): void {
  const gatewayState = useStore($gatewayState)
  // The active socket is part of the route: a switch to another gateway re-reads the mode.
  const routeIdentity = useStore($gateway)

  useApprovalOwnerSync(useFocusedApprovalOwner(), portal && !barOpen && gatewayState === 'open', routeIdentity)
}

const onBar = (item: StatusbarItem, contributed: ReadonlySet<string>) =>
  CHAT_STATUS_IDS.includes(item.id) || TRAILING_STATUS_IDS.includes(item.id) || contributed.has(item.id)

const isTrailing = (item: StatusbarItem) => TRAILING_STATUS_IDS.includes(item.id)

/** The bar's movable items in shipped order: the chat's readouts, then plugins'. The update pills
 *  stay out — they close the bar wherever the rest is moved, so a waiting update is never the chip
 *  a narrow window clips. */
function leadingItems(items: readonly StatusbarItem[], contributed: ReadonlySet<string>): StatusbarItem[] {
  return [
    ...CHAT_STATUS_IDS.flatMap(id => items.filter(item => item.id === id)),
    ...items.filter(item => contributed.has(item.id) && !CHAT_STATUS_IDS.includes(item.id) && !isTrailing(item))
  ]
}

/** The ids the user can arrange, hidden ones included, so a move keeps a hidden chip's place. */
function sortableCandidateIds(items: readonly StatusbarItem[], contributed: ReadonlySet<string>): string[] {
  return [...new Set(leadingItems(items, contributed).map(item => item.id))]
}

/** The classic bar's hide rule: a readout the user switched off stays off. An item without a
 *  toggle is never listed there and always shows; locked ones (the update pills) cannot be hidden.
 *  The rest are laid out in the user's saved `order` (store/statusbar-prefs.ts). */
export function statusBarItems(
  items: readonly StatusbarItem[],
  contributed: ReadonlySet<string>,
  hiddenIds: readonly string[] = [],
  order: readonly string[] = []
): StatusbarItem[] {
  const shown = items.filter(
    item =>
      !item.hidden &&
      (item.lockedVisible || !item.toggleLabel || !hiddenIds.includes(item.id)) &&
      item.label !== STATUSBAR_WAITING
  )

  const leading = leadingItems(shown, contributed)
  const byId = new Map(leading.map(item => [item.id, item]))

  return [
    ...orderStatusbarIds([...byId.keys()], order).map(id => byId.get(id)!),
    ...TRAILING_STATUS_IDS.flatMap(id => shown.filter(item => item.id === id))
  ]
}

/** Everything else the classic bar held; the bar's own items too while it is collapsed, so
 *  collapsing it never strands a readout. */
export function systemStatusItems(
  items: readonly StatusbarItem[],
  contributed: ReadonlySet<string>,
  barOpen: boolean
): StatusbarItem[] {
  return items.filter(item => !CARRIED_BY_CHROME.has(item.id) && !(barOpen && onBar(item, contributed)))
}

/** Whether the open bar's frame owns the right-click menu root. The frame must stay the trigger —
 *  chips, the gaps between them and the toggle are one target, and the bar can end up with no
 *  chips at all — while the strip is the only place that knows what can be toggled, so it renders
 *  the menu's content. */
const PortalStatusBarMenuContext = createContext(false)

/** The bar's frame, mounted once by the rail: the chips it is handed while open, and its toggle.
 *  Portalled to the body so it stands in the canvas under the workspace frame on every page. */
export function PortalStatusBar({ children }: { children?: ReactNode }) {
  const portal = useStore($portalShell)
  const advanced = useStore($showsAdvancedChrome)
  const open = useStore($portalStatusBarOpen)
  const shown = portal && advanced
  const effectiveOpen = shown && open
  const copy = usePortalStatusBarCopy()
  const label = open ? copy.collapse : copy.open
  useCollapsedApprovalModeSync(portal, effectiveOpen)

  useEffect(() => {
    const root = document.documentElement

    root.toggleAttribute(OPEN_ATTRIBUTE, effectiveOpen)

    return () => root.removeAttribute(OPEN_ATTRIBUTE)
  }, [effectiveOpen])

  if (!shown) {
    return null
  }
  const frame = (
    <div data-open={open || undefined} data-slot="portal-status-bar">
      <PortalStatusBarMenuContext.Provider value={open}>{children}</PortalStatusBarMenuContext.Provider>
      <Tip label={<TipKeybindLabel actionId="view.toggleStatusbar" text={label} />}>
        <button
          aria-expanded={open}
          aria-label={label}
          data-slot="portal-status-bar-toggle"
          onClick={() => setPortalStatusBarOpen(!open)}
          type="button"
        >
          <span aria-hidden />
        </button>
      </Tip>
    </div>
  )

  return createPortal(
    // Collapsed, the bar is just its toggle: there is no strip to publish what the menu would
    // edit, so the menu waits for the bar to open. Open, the whole frame is the target.
    open ? (
      <ContextMenu>
        <ContextMenuTrigger asChild>{frame}</ContextMenuTrigger>
      </ContextMenu>
    ) : (
      frame
    ),
    document.body
  )
}

/** One chip on the bar, in the box the bar lays out. A sortable chip is its own keyboard stop for
 *  the move (Space lifts it, arrows carry it, Space drops it, Escape puts it back). Only a press or
 *  key aimed at the box itself starts a move: Space on the chip's own button is that button's, and a
 *  click that does not travel past the pointer's activation distance stays a click.
 *
 *  The press arms in the capture phase, before the chip's own element sees it: a menu chip's Radix
 *  trigger cancels its pointerdown, and dnd-kit ignores a cancelled one. A press inside a menu the
 *  chip portalled to the body still bubbles here through React, so it must land in the box's DOM. */
function SortableStatusChip({
  children,
  item,
  onPress
}: {
  children: ReactNode
  item: StatusbarItem
  onPress: () => void
}) {
  const { attributes, isDragging, listeners, setNodeRef, transform, transition } = useSortable({ id: item.id })

  return (
    <div
      {...attributes}
      aria-label={item.toggleLabel ?? item.title ?? item.id}
      data-dragging={isDragging || undefined}
      data-slot="portal-status-bar-chip"
      data-status-item={item.id}
      onKeyDown={event => {
        if (event.target === event.currentTarget) {
          listeners?.onKeyDown?.(event)
        }
      }}
      onPointerDownCapture={event => {
        if (event.target instanceof Node && event.currentTarget.contains(event.target)) {
          onPress()
          listeners?.onPointerDown?.(event)
        }
      }}
      ref={setNodeRef}
      style={{
        // A row: the lifted chip travels on x only.
        transform: transform ? `translate3d(${transform.x}px, 0, 0)` : undefined,
        transition: isDragging ? undefined : transition
      }}
    >
      {children}
    </div>
  )
}

function StaticStatusChip({ children, item }: { children: ReactNode; item: StatusbarItem }) {
  return (
    <div data-slot="portal-status-bar-chip" data-status-item={item.id}>
      {children}
    </div>
  )
}

/** The open bar's chips, rendered where the status data lives. */
/** The bar's chip row: a scroller with a fade on whichever end still has chips past it. The readouts
 *  stay outside it (portal-status-bar.tsx), so panning the chips never moves the numbers. */
export function StatusChipScroller({ children }: { children: ReactNode }) {
  const rowRef = useChipRowScroll()

  return (
    <div data-slot="portal-status-bar-scroll">
      <div data-slot="portal-status-bar-items" ref={rowRef}>
        {children}
      </div>
    </div>
  )
}

/** The chip row pans when the bar is narrower than its chips. The fade on each end follows what is
 *  actually left to reach, so it shows on the side with chips past it and nowhere else. Written
 *  straight onto the wrapper's attributes: this runs on every scroll frame, and the chips below it
 *  are a drag surface that should not re-render for a fade. */
function useChipRowScroll() {
  const ref = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    const node = ref.current
    const wrapper = node?.parentElement

    if (!node || !wrapper) {
      return
    }

    // The row opens at its start, where the machine numbers are: at a narrow width the chips pan off
    // the end, and the numbers the bar exists for stay in sight.
    const sync = () => {
      const max = node.scrollWidth - node.clientWidth

      wrapper.toggleAttribute('data-fade-start', node.scrollLeft > 1)
      wrapper.toggleAttribute('data-fade-end', max > 1 && node.scrollLeft < max - 1)
    }

    // A wheel with no sideways intent pans the row instead of the page under it, but only while
    // there is something to pan to. The vertical wheel is inverted on purpose: wheel up walks the row
    // to the right, wheel down to the left, the way the row would move under a hand pushing it. A
    // trackpad's own horizontal gesture (deltaX) keeps its natural direction and is left alone.
    const onWheel = (event: WheelEvent) => {
      if (node.scrollWidth - node.clientWidth < 1 || Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
        return
      }

      event.preventDefault()
      node.scrollLeft -= event.deltaY
    }

    const observer = typeof ResizeObserver === 'undefined' ? null : new ResizeObserver(sync)

    // Chips appear and disappear with the gateway, so the observed set follows the row's children.
    const watch = () => {
      observer?.disconnect()
      observer?.observe(node)

      for (const child of Array.from(node.children)) {
        observer?.observe(child)
      }

      sync()
    }

    const mutation = typeof MutationObserver === 'undefined' ? null : new MutationObserver(watch)

    mutation?.observe(node, { childList: true, subtree: true })
    node.addEventListener('scroll', sync, { passive: true })
    node.addEventListener('wheel', onWheel, { passive: false })
    watch()

    return () => {
      node.removeEventListener('scroll', sync)
      node.removeEventListener('wheel', onWheel)
      observer?.disconnect()
      mutation?.disconnect()
    }
  }, [])

  return ref
}

export function PortalStatusBarItems(props: { contributed: ReadonlySet<string>; items: readonly StatusbarItem[] }) {
  const navigate = useNavigate()
  const hiddenIds = useStore($statusbarHiddenIds)
  const order = useStore($statusbarOrder)
  const inFrameMenu = useContext(PortalStatusBarMenuContext)
  const copy = usePortalStatusBarCopy()
  // Escape during a move cancels the move and nothing under it (lib/escape-layers.ts).
  const releaseEscape = useRef<(() => void) | null>(null)
  // Whether the latest press on a chip became a drag: a menu chip opens on release only if not.
  const pressDragged = useRef(false)
  const dragHost = useMemo(() => ({ pressBecameDrag: () => pressDragged.current }), [])

  // A small travel before a press becomes a move, so a click still opens a chip's popover or runs it.
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 4 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates
    })
  )

  useEffect(
    () => () => {
      releaseEscape.current?.()
      releaseEscape.current = null
    },
    []
  )

  // dnd-kit's pointer sensor cancels on the Escape keydown at the document, before that keydown
  // reaches the window handlers of the layers under the move, so the move keeps its escape layer
  // until the event is done (a task later, not a microtask, which can run between listeners).
  const endMove = () => {
    const release = releaseEscape.current

    releaseEscape.current = null

    if (release) {
      window.setTimeout(release, 0)
    }
  }

  const startMove = () => {
    endMove()
    pressDragged.current = true

    const releaseLayer = pushEscapeLayer(ESCAPE_PRIORITY.drag)

    // Marks the Escape handled for the layers that honour `defaultPrevented` (Radix's dismiss
    // included) without stopping it, so the sensors still see it and cancel the move.
    const claimEscape = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault()
      }
    }

    window.addEventListener('keydown', claimEscape, true)
    releaseEscape.current = () => {
      window.removeEventListener('keydown', claimEscape, true)
      releaseLayer()
    }
  }

  const shown = statusBarItems(props.items, props.contributed, hiddenIds, order)
  const sortable = shown.filter(item => !isTrailing(item))
  const sortableIds = sortable.map(item => item.id)

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    endMove()

    if (!over || active.id === over.id) {
      return
    }

    const from = sortableIds.indexOf(String(active.id))
    const to = sortableIds.indexOf(String(over.id))

    if (from >= 0 && to >= 0) {
      moveStatusbarItems(sortableCandidateIds(props.items, props.contributed), arrayMove(sortableIds, from, to))
    }
  }

  // `statusBarItems` has already dropped hidden readouts, so the menu lists the raw candidates
  // instead: a hidden one has to be there to be switched back on. Waiting readouts stay listed
  // too — their toggle does not depend on a value having arrived.
  const toggleItems = props.items.filter(item => !item.hidden && item.toggleLabel && onBar(item, props.contributed))

  const menu = (
    <ContextMenuContent className="w-52">
      <StatusbarVisibilityRows hiddenIds={hiddenIds} items={toggleItems} />
      {/* Its own row: the show/hide reset is shared with the classic bar, which has no order. */}
      <ContextMenuItem
        disabled={isStatusbarOrderDefault(order)}
        onSelect={event => {
          event.preventDefault()
          resetStatusbarOrder()
        }}
      >
        <span className="truncate">{copy.resetOrder}</span>
      </ContextMenuItem>
    </ContextMenuContent>
  )

  // The readouts ride the same scroller as the chips: one row, one track, so a narrow bar pans the
  // whole line instead of dropping items off it. Asked here rather than in the frame because the
  // scroller lives here, and the question is the same one the chat column asks, so exactly one of the
  // two mounts at a time.
  const hostsReadouts = useStatusBarHostsReadouts()

  const chips = (
    <StatusChipScroller>
      {hostsReadouts && <HermesStatusStrip />}
      <DndContext
        accessibility={{
          screenReaderInstructions: { draggable: copy.reorderInstructions }
        }}
        collisionDetection={closestCenter}
        onDragCancel={endMove}
        onDragEnd={handleDragEnd}
        onDragStart={startMove}
        sensors={sensors}
      >
        <SortableContext items={sortableIds} strategy={horizontalListSortingStrategy}>
          <StatusbarDragHostContext.Provider value={dragHost}>
            {sortable.map(item => (
              <SortableStatusChip
                item={item}
                key={item.id}
                onPress={() => {
                  pressDragged.current = false
                }}
              >
                <StatusbarItemView item={item} navigate={navigate} />
              </SortableStatusChip>
            ))}
          </StatusbarDragHostContext.Provider>
        </SortableContext>
      </DndContext>
      {shown.filter(isTrailing).map(item => (
        <StaticStatusChip item={item} key={item.id}>
          <StatusbarItemView item={item} navigate={navigate} />
        </StaticStatusChip>
      ))}
      {inFrameMenu && menu}
    </StatusChipScroller>
  )

  // In the bar the frame is the target, so its toggle and empty space reach the menu even when
  // every chip is hidden. Standalone (a test, another surface) the strip is its own target.
  return inFrameMenu ? (
    chips
  ) : (
    <ContextMenu>
      <ContextMenuTrigger asChild>{chips}</ContextMenuTrigger>
      {menu}
    </ContextMenu>
  )
}

/** The System popover's rows under the machine card: what the classic bar held that the open status
 *  bar does not show. While the preference is open but the responsive CSS has taken the bar off
 *  screen, the bar's own items join them: there is no other pointer path to that readout. */
export function PortalSystemStatus(props: { contributed: ReadonlySet<string>; items: readonly StatusbarItem[] }) {
  const advanced = useStore($showsAdvancedChrome)
  const open = useStore($portalStatusBarOpen)
  const hiddenByViewport = useBarHiddenByViewport()

  return (
    <div data-slot="portal-system-status">
      <StatusbarControls
        items={systemStatusItems(props.items, props.contributed, advanced && open && !hiddenByViewport)}
        sidebar
      />
    </div>
  )
}
