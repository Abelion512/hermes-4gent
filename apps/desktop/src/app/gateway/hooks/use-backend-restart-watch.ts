import { useStore } from '@nanostores/react'
import { useEffect, useRef, useState } from 'react'

import {
  dismissBackendRestartPrompt,
  initialBackendRestartWatch,
  stepBackendRestartWatch,
  type BackendRestartWatchState
} from '@/store/backend-restart-watch'
import { $activeGatewayRoute, gatewayRouteState } from '@/store/gateway'
import { $workingSessionIds } from '@/store/session-states'
import { $connection } from '@/store/session'
import { $gatewayRestarting, runGatewayRestart } from '@/store/system-actions'

/** How often the watch re-reads the connection. Cheap: atom reads and one subtraction. */
const TICK_MS = 1_000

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
  const [state, setState] = useState<BackendRestartWatchState>(initialBackendRestartWatch)
  const stateRef = useRef(state)
  stateRef.current = state
  const restartingRef = useRef(restarting)
  restartingRef.current = restarting

  useEffect(() => {
    const step = () => {
      const connected = gatewayRouteState($connection.get()?.connectionId ?? null, $activeGatewayRoute.get()).open
      const next = stepBackendRestartWatch(stateRef.current, {
        connected,
        now: Date.now(),
        restarting: restartingRef.current,
        turnRunning: $workingSessionIds.get().length > 0
      })

      if (next.state !== stateRef.current) {
        stateRef.current = next.state
        setState(next.state)
      }

      if (next.action === 'restart') {
        void runGatewayRestart().catch(() => undefined)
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
    restart: () => {
      void runGatewayRestart().catch(() => undefined)
    },
    dismiss: () => {
      const next = dismissBackendRestartPrompt(stateRef.current)
      stateRef.current = next
      setState(next)
    }
  }
}
