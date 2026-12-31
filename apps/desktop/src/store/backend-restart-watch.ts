import { atom } from 'nanostores'

import {
  AUTO_RESTART_ATTEMPT_LIMIT,
  BACKEND_DOWN_SETTLE_MS,
  backendRestartAction
} from '@/lib/backend-restart-policy'

/**
 * The state machine behind the backend-down popup.
 *
 * `backend-restart-policy` answers "what should happen right now" from facts about this instant.
 * This keeps the facts it needs across ticks: when the outage began, how many automatic restarts
 * were already spent on it, and whether the user already said "not now".
 *
 * Two rules it owns that the policy cannot:
 *   - "Not now" means not now. A dismissed popup stays dismissed for the rest of the outage; the
 *     policy would otherwise ask again on the next tick, which is the nagging the user opted out of.
 *     Reconnecting is what clears it.
 *   - One ask, one restart. The state moves only when the action changes, so a tick that repeats
 *     'ask' does not reopen anything and a tick that repeats 'restart' cannot spend two attempts.
 *
 * Pure step function, so every one of those boundaries is assertable without a window.
 */

export interface BackendRestartWatchState {
  /**
   * The connection this outage belongs to, or null before one was named. An outage is a fact
   * about one backend: carrying its timer and its spent attempts onto another connection would
   * restart a backend that never went down.
   */
  owner: string | null
  /** When this outage began, or null while the backend is answering. */
  downSince: number | null
  /** Automatic restarts already spent on this outage. */
  attempts: number
  /** The popup is up. */
  promptOpen: boolean
  /** The user answered "not now" for this outage. */
  dismissed: boolean
}

export const initialBackendRestartWatch: BackendRestartWatchState = {
  owner: null,
  downSince: null,
  attempts: 0,
  promptOpen: false,
  dismissed: false
}

export interface BackendRestartWatchInput {
  /** The connection this tick is about. Omitted means "the same one as before". */
  owner?: string | null
  connected: boolean
  now: number
  turnRunning: boolean
  restarting: boolean
  /** Overridable for tests; production uses the policy's limit. */
  attemptLimit?: number
}

export type BackendRestartWatchAction = 'none' | 'restart' | 'ask'

export interface BackendRestartWatchStep {
  state: BackendRestartWatchState
  action: BackendRestartWatchAction
}

export function stepBackendRestartWatch(
  state: BackendRestartWatchState,
  input: BackendRestartWatchInput
): BackendRestartWatchStep {
  // A different connection is a different backend: its outage has not happened yet, and the
  // attempts spent on the last one are not its budget.
  if (input.owner !== undefined && input.owner !== state.owner) {
    const switched = { ...initialBackendRestartWatch, owner: input.owner }

    if (input.connected) {
      return { state: switched, action: 'none' }
    }

    state = switched
  }

  if (input.connected) {
    const atRest =
      state.downSince === null && state.attempts === 0 && !state.promptOpen && !state.dismissed

    return { state: atRest ? state : initialBackendRestartWatch, action: 'none' }
  }

  const downSince = state.downSince ?? input.now

  const started = state.downSince === null ? { ...state, downSince } : state

  if (started.promptOpen || started.dismissed) {
    return { state: started, action: 'none' }
  }

  const action = backendRestartAction({
    connected: false,
    downForMs: input.now - downSince,
    attempts: started.attempts,
    restarting: input.restarting,
    turnRunning: input.turnRunning,
    attemptLimit: input.attemptLimit ?? AUTO_RESTART_ATTEMPT_LIMIT
  })

  if (action === 'restart') {
    return {
      state: { ...started, attempts: started.attempts + 1 },
      action: 'restart'
    }
  }

  if (action === 'ask') {
    return {
      state: { ...started, promptOpen: true },
      action: 'ask'
    }
  }

  return { state: started, action: 'none' }
}

/** The user answered the popup. Stays quiet until the backend answers again. */
export function dismissBackendRestartPrompt(state: BackendRestartWatchState): BackendRestartWatchState {
  return { ...state, promptOpen: false, dismissed: true }
}

/** Whether the popup should be drawn right now. */
/** The whole watch state, so the hook reads it as an atom instead of mirroring it into a ref. */
export const $backendRestartWatch = atom<BackendRestartWatchState>(initialBackendRestartWatch)

export { BACKEND_DOWN_SETTLE_MS }
