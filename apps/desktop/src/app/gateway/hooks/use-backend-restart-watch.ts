import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { translateNow } from '@/i18n'
import {
  $backendRestartWatch,
  dismissBackendRestartPrompt,
  stepBackendRestartWatch
} from '@/store/backend-restart-watch'
import { $activeGatewayRoute, gatewayRouteState } from '@/store/gateway'
import { notifyError } from '@/store/notifications'
import { $connection } from '@/store/session'
import { $workingSessionIds } from '@/store/session-states'
import { $gatewayRestarting, runGatewayRestart } from '@/store/system-actions'

/** How often the watch re-reads the connection. Cheap: atom reads and one subtraction. */
const TICK_MS = 1_000

/**
 * Start a restart and make sure a failure is seen.
 *
 * `runGatewayRestart` already notifies the failures it catches itself, but anything thrown before
 * its own try block (capturing the target, the shared-gateway confirm) would reject this promise
 * with nobody listening. Reporting it the same way keeps the popup honest: the user always learns
 * that the restart did not happen.
 */
function restartNow(): void {
  void runGatewayRestart().catch((error: unknown) => {
    notifyError(error, translateNow('commandCenter.gatewayRestartFailed'))
  })
}

export interface BackendRestartWatch {
  /** Draw the popup. */
  open: boolean
  /** Automatic restarts already spent on this outage. */
  attempts: number
  /** A restart is in flight, automatic or from the popup. */
  restarting: boolean
  restart: () => void
  dismiss: () => void
}

/**
 * Feeds the restart policy from the live connection and carries out what it decides.
 *
 * Reads only what the app already publishes: whether the active route's socket is open, whether a
 * turn is running, and whether a restart is in flight. It never dials or probes anything itself, so
 * a blip that the normal reconnect recovers from is seen as a blip and nothing else.
 */
export function useBackendRestartWatch(): BackendRestartWatch {
  const restarting = useStore($gatewayRestarting)
  const state = useStore($backendRestartWatch)

  useEffect(() => {
    const step = () => {
      const connected = gatewayRouteState($connection.get()?.connectionId ?? null, $activeGatewayRoute.get()).open
      const owner = $connection.get()?.connectionId ?? null
      const current = $backendRestartWatch.get()
      const next = stepBackendRestartWatch(current, {
        connected,
        owner,
        now: Date.now(),
        restarting: $gatewayRestarting.get(),
        turnRunning: $workingSessionIds.get().length > 0
      })

      if (next.state !== current) {
        $backendRestartWatch.set(next.state)
      }

      if (next.action === 'restart') {
        restartNow()
      }
    }

    step()
    const timer = window.setInterval(step, TICK_MS)

    return () => window.clearInterval(timer)
  }, [])

  return {
    open: state.promptOpen,
    attempts: state.attempts,
    restarting,
    restart: restartNow,
    dismiss: () => {
      $backendRestartWatch.set(dismissBackendRestartPrompt($backendRestartWatch.get()))
    }
  }
}
