import { type RefObject, useEffect, useState } from 'react'

import { getLocalHardware } from '@/hermes'
import { useI18n } from '@/i18n'
import type { LocalHardware } from '@/types/hermes'

// The status bar's host readouts: RAM, CPU temperature and the 1-minute load average, prepended to the
// bar. They read the same /api/local-models/hardware facts the GPU chip polls, so every
// number is the machine's own — a host with no thermal sensor (a cloud VM has none) says so
// instead of guessing one. The chips wear the bar's own chip slot, so they look like the
// chips already there and add no styling of their own.
const POLL_MS = 5_000

const GIB = 1 << 30

function gb(bytes: number | null | undefined): string {
  return typeof bytes === 'number' && Number.isFinite(bytes) ? `${(bytes / GIB).toFixed(1)}G` : '—'
}

export function formatCelsius(celsius: number | null | undefined): string {
  return typeof celsius === 'number' && Number.isFinite(celsius) ? `${Math.round(celsius)}°C` : '—'
}

export function formatLoad(load: number | null | undefined): string {
  return typeof load === 'number' && Number.isFinite(load) ? load.toFixed(2) : '—'
}

/** A wheel notch turns the bar: up goes left, down goes right. A trackpad's own horizontal
 *  delta is honoured as-is. */
export function stripWheelDelta(event: Pick<WheelEvent, 'deltaX' | 'deltaY'>): number {
  if (Math.abs(event.deltaX) > Math.abs(event.deltaY)) {
    return event.deltaX
  }

  return event.deltaY
}

export function useBarWheelScroll(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = ref.current

    if (!element) {
      return
    }

    const onWheel = (event: WheelEvent) => {
      // Nothing hidden, nothing to turn: leave the wheel to whatever is underneath.
      if (element.scrollWidth <= element.clientWidth) {
        return
      }

      const delta = stripWheelDelta(event)

      if (!delta) {
        return
      }

      // A native listener, not React's onWheel: React binds wheel handlers passively at the
      // root, where preventDefault does nothing and the page would scroll with the bar.
      event.preventDefault()
      element.scrollLeft += delta
    }

    element.addEventListener('wheel', onWheel, { passive: false })

    return () => element.removeEventListener('wheel', onWheel)
  }, [ref])
}

export function useBarDragScroll(ref: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const element = ref.current

    if (!element) {
      return
    }

    let drag: { pointerId: number; startLeft: number; startX: number } | null = null

    // A press that lands on a chip, a button or a link belongs to that control.
    const ownedByControl = (target: EventTarget | null) =>
      target instanceof Element &&
      target.closest('[data-slot="portal-status-bar-chip"], button, a, input, [role="menu"]') !== null

    const onPointerDown = (event: PointerEvent) => {
      // Touch pans the row natively (overflow-x: auto); only a mouse or pen grabs it.
      if (event.pointerType === 'touch' || event.button !== 0 || ownedByControl(event.target)) {
        return
      }

      if (element.scrollWidth <= element.clientWidth) {
        return
      }

      drag = { pointerId: event.pointerId, startLeft: element.scrollLeft, startX: event.clientX }
      element.setPointerCapture?.(event.pointerId)
      // No text selection while the bar is being dragged.
      event.preventDefault()
    }

    const onPointerMove = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) {
        return
      }

      element.scrollLeft = drag.startLeft - (event.clientX - drag.startX)
    }

    const endDrag = (event: PointerEvent) => {
      if (!drag || event.pointerId !== drag.pointerId) {
        return
      }

      drag = null
    }

    element.addEventListener('pointerdown', onPointerDown)
    element.addEventListener('pointermove', onPointerMove)
    element.addEventListener('pointerup', endDrag)
    element.addEventListener('pointercancel', endDrag)

    return () => {
      element.removeEventListener('pointerdown', onPointerDown)
      element.removeEventListener('pointermove', onPointerMove)
      element.removeEventListener('pointerup', endDrag)
      element.removeEventListener('pointercancel', endDrag)
    }
  }, [ref])
}

/** The host facts, polled while the bar is on screen. */
export function useSystemVitals(): LocalHardware | null {
  const [hardware, setHardware] = useState<LocalHardware | null>(null)

  useEffect(() => {
    let cancelled = false
    let timer: number | null = null

    const poll = async () => {
      // A hidden window has nobody watching; resume on visibilitychange rather than reading
      // the host every 5s behind a backgrounded tab.
      if (typeof document !== 'undefined' && document.hidden) {
        return
      }

      try {
        const next = await getLocalHardware()

        if (!cancelled) {
          setHardware(next)
        }
      } catch {
        // One failed poll is not a host without facts: keep the numbers already on the bar
        // rather than blanking readouts the reader was just looking at.
      }

      if (!cancelled) {
        timer = window.setTimeout(() => void poll(), POLL_MS)
      }
    }

    const onVisibilityChange = () => {
      if (typeof document === 'undefined' || document.hidden || cancelled) {
        return
      }

      if (timer !== null) {
        window.clearTimeout(timer)
        timer = null
      }

      void poll()
    }

    document.addEventListener('visibilitychange', onVisibilityChange)

    void poll()

    return () => {
      cancelled = true
      document.removeEventListener('visibilitychange', onVisibilityChange)

      if (timer !== null) {
        window.clearTimeout(timer)
      }
    }
  }, [])

  return hardware
}

/** The three host readouts, in the bar's own chip slot: same box, same type, same tokens as
 *  every chip already on the bar. */
export function SystemVitalsChips() {
  const { t } = useI18n()
  const copy = t.shell.statusbar.systemVitals
  const hardware = useSystemVitals()
  const ramUsed = hardware ? hardware.ram_total_bytes - hardware.ram_available_bytes : null
  const tempC = hardware?.cpu_temp_c
  const load1 = hardware?.load_1
  // A readout the host cannot answer is not a chip: no dash, no empty box, no width spent on
  // saying nothing. A machine with no thermal zone has no temperature; one with no GPU has no VRAM.
  const hasRam = ramUsed != null && (hardware?.ram_total_bytes ?? 0) > 0
  const hasTemp = typeof tempC === 'number' && Number.isFinite(tempC)
  const hasLoad = typeof load1 === 'number' && Number.isFinite(load1)

  if (!hasRam && !hasTemp && !hasLoad) {
    return null
  }

  return (
    <>
      {hasRam ? (
        <div data-slot="portal-status-bar-chip" data-status-item="system-vitals-ram">
          <span className="flex h-full items-center whitespace-nowrap tabular-nums">
            {copy.ram} {gb(ramUsed)}/{gb(hardware?.ram_total_bytes)}
          </span>
        </div>
      ) : null}

      {hasTemp ? (
        <div data-slot="portal-status-bar-chip" data-status-item="system-vitals-temp">
          <span className="flex h-full items-center whitespace-nowrap tabular-nums">
            {copy.temp} {formatCelsius(tempC)}
          </span>
        </div>
      ) : null}

      {hasLoad ? (
        <div data-slot="portal-status-bar-chip" data-status-item="system-vitals-load">
          <span className="flex h-full items-center whitespace-nowrap tabular-nums">
            {/* One number only: the 1-minute average, the load the machine is under right now. */}
            {copy.load} {formatLoad(load1)}
          </span>
        </div>
      ) : null}
    </>
  )
}
