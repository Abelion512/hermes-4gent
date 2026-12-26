/**
 * The door: the one switch every OpenUI surface reads, and the gate that shows a
 * surface or its own words. There is no renderer here any more — both directive
 * names draw the Intelligent UI surface (`intelligent-ui-surface.tsx`).
 */
import type { ReactNode } from 'react'

/** The hidden door's parameter, read from the query string or the hash. */
export const OPENUI_DOOR_PARAM = 'openui'

/** On only when the address bar explicitly opts into OpenUI. */
export function openuiEnabled(): boolean {
  try {
    const location = globalThis.location

    if (!location) {
      return false
    }

    const query = new URLSearchParams(location.search ?? '').get(OPENUI_DOOR_PARAM)
    const hash = new URLSearchParams((location.hash ?? '').replace(/^#/, '')).get(OPENUI_DOOR_PARAM)
    const door = (query ?? hash ?? '').trim().toLowerCase()

    // Opt-in only. `?openui=0`, an empty value or no parameter at all all mean
    // Hermes UI, which is what the chat has always been.
    return door === '1' || door === 'true' || door === 'on' || door === 'yes'
  } catch {
    // No address bar to read (a worker, a frame without one): the default, Hermes UI.
    return false
  }
}

/** The door, live: a surface that calls this asks the address bar on every render. */
export function useOpenuiEnabled(): boolean {
  return openuiEnabled()
}

/**
 * The one door every OpenUI surface goes through. `off` is what the reader gets
 * when the switch is off, and it is a real alternative — the directive's own
 * words preserved as readable prose, never an empty slot.
 */
export function OpenUiGate({ children, off }: { children?: ReactNode; off: ReactNode }): ReactNode {
  return useOpenuiEnabled() ? children : off
}

