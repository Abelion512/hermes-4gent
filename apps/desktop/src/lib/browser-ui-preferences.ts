import type { HermesApiRequest } from '@/global'

import { ReadBackoffGate } from './read-backoff'
import type { UiPreferencesBridge, UiPreferencesSnapshot } from './ui-preferences/sync'

const PATH = '/api/ui-preferences'
// The poll interval must outlast the read it starts. At 10s/10s a gateway slower than the timeout
// kept one read in flight at all times and every attempt timed out again (nine calls, each stopping
// at exactly 10,000 ms, during one session open on a loaded machine).
const POLL_MS = 15_000
const READ_TIMEOUT_MS = 10_000

let bootSnapshot: null | UiPreferencesSnapshot = null

export function setBrowserUiPreferencesBootSnapshot(snapshot: null | UiPreferencesSnapshot): void {
  bootSnapshot = snapshot
}

function takeBootSnapshot(): null | UiPreferencesSnapshot {
  const snapshot = bootSnapshot
  bootSnapshot = null

  return snapshot
}

/**
 * The Webapp's door to the serving machine's UI preferences store. The server
 * cannot push, so changes made by another device, origin or native Desktop on
 * that machine arrive by a cheap poll while this tab is visible, and at once
 * when the tab regains focus.
 *
 * One read at a time: a tick that lands while a read is still in flight is
 * skipped, never stacked, and a failed read backs off (10s, 30s, 60s) instead
 * of re-arming on the next tick.
 */
export function createBrowserUiPreferences(
  api: <T>(request: HermesApiRequest) => Promise<T>,
  initialSnapshot: null | UiPreferencesSnapshot = takeBootSnapshot()
): UiPreferencesBridge {
  const read = () => api<UiPreferencesSnapshot>({ path: PATH, timeoutMs: READ_TIMEOUT_MS })

  return {
    ...(initialSnapshot ? { snapshot: initialSnapshot } : {}),
    read,
    write: payload => api<UiPreferencesSnapshot>({ body: payload, method: 'PATCH', path: PATH, timeoutMs: READ_TIMEOUT_MS }),
    onChanged: callback => {
      const gate = new ReadBackoffGate()
      let inFlight = false
      let stopped = false
      let timer: null | number = null

      const schedule = (delay: number) => {
        if (!stopped && timer === null) {
          timer = window.setTimeout(tick, delay)
        }
      }

      const tick = () => {
        timer = null

        if (stopped || inFlight || document.visibilityState !== 'visible') {
          return
        }

        inFlight = true

        read()
          .then(
            snapshot => {
              gate.succeed()
              callback(snapshot)
            },
            () => {
              gate.fail()
            }
          )
          .finally(() => {
            inFlight = false
            // A failure's own delay is the next attempt: nothing re-arms under a read that just
            // timed out. A success returns to the plain poll interval.
            schedule(gate.allows() ? POLL_MS : gate.blockedForMs())
          })
      }

      // A tab that just came back asks at once, unless the store is already backing off.
      const wake = () => {
        if (stopped || inFlight || !gate.allows()) {
          return
        }

        if (timer !== null) {
          window.clearTimeout(timer)
          timer = null
        }

        tick()
      }

      schedule(POLL_MS)
      window.addEventListener('focus', wake)
      document.addEventListener('visibilitychange', wake)

      return () => {
        stopped = true

        if (timer !== null) {
          window.clearTimeout(timer)
          timer = null
        }

        window.removeEventListener('focus', wake)
        document.removeEventListener('visibilitychange', wake)
      }
    }
  }
}
