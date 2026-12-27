/**
 * Auto-restart policy for a gateway that stopped answering.
 *
 * Why this exists
 * ───────────────
 * Reconnection is already automatic: the socket closes, backoff redials, and the
 * window keeps trying. That covers a dropped transport. It does not cover a
 * backend PROCESS that is gone — nothing redials a process that will not answer,
 * so the window sits on a dead connection until the user finds Restart in the
 * command palette or the plugin banner. A user should not have to know about
 * either to get their app back.
 *
 * This policy decides, from signals the app already has, whether the backend has
 * been gone long enough to act on, whether to restart it without asking, and when
 * to stop trying and put the decision in front of the user instead.
 *
 * The rules, in the order they apply:
 *   1. Connected, or a restart already in flight: do nothing. A second restart
 *      racing the first is how a restart loop starts.
 *   2. Shorter than the settle window: still a blip. A redial, a wake or a slow
 *      bind takes seconds; restarting inside that window kills a healthy process.
 *   3. A turn is running: never restart automatically. The gateway is alive
 *      enough to work, and a restart interrupts the turn — the same mid-turn
 *      teardown `gateway-liveness-policy` exists to prevent. Ask instead.
 *   4. Auto attempts left: restart once this attempt's backoff has elapsed, so a
 *      process that dies again immediately is not hammered.
 *   5. Attempts spent: ask, and stop. The popup stays the only way forward until
 *      the user answers; nothing retries behind their back.
 *
 * Pure and Electron-free so every boundary is assertable directly.
 */

/** How long a backend must stay unreachable before it counts as gone rather than blipping. */
export const BACKEND_DOWN_SETTLE_MS = 10_000

/** Automatic restarts allowed per outage. Two covers a crash-on-start; a third would be a loop. */
export const AUTO_RESTART_ATTEMPT_LIMIT = 2

/** Wait before auto attempt `attempt` (0-based). The first is immediate: the process is already down. */
export function autoRestartBackoffMs(attempt: number): number {
  return attempt <= 0 ? 0 : 30_000
}

export type BackendRestartAction =
  /** Nothing to do: connected, or a restart is already running. */
  | 'idle'
  /** Not long enough, or not this policy's turn yet: keep watching. */
  | 'wait'
  /** Restart the gateway now, without asking. */
  | 'restart'
  /** Show the popup and let the user decide. */
  | 'ask'

export interface BackendRestartInput {
  /** The active route's connection state. */
  connected: boolean
  /** How long the active route has been not-connected, in milliseconds. */
  downForMs: number
  /** Automatic restart attempts already spent on this outage. */
  attempts: number
  /** A restart (manual or automatic) is in flight. */
  restarting: boolean
  /** A turn is running on this gateway. */
  turnRunning: boolean
  /** How many automatic restarts one outage may spend. Defaults to AUTO_RESTART_ATTEMPT_LIMIT. */
  attemptLimit?: number
}

export function backendRestartAction(input: BackendRestartInput): BackendRestartAction {
  if (input.connected || input.restarting) {
    return 'idle'
  }

  if (input.downForMs < BACKEND_DOWN_SETTLE_MS) {
    return 'wait'
  }

  if (input.turnRunning) {
    return 'ask'
  }

  if (input.attempts >= (input.attemptLimit ?? AUTO_RESTART_ATTEMPT_LIMIT)) {
    return 'ask'
  }

  const waited = input.downForMs - BACKEND_DOWN_SETTLE_MS

  return waited >= autoRestartBackoffMs(input.attempts) ? 'restart' : 'wait'
}
