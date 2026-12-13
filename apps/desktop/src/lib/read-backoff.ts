/**
 * Backoff for background reads of the boot and status endpoints.
 *
 * The failure this exists for: a poll whose interval is not longer than its own timeout re-arms
 * under itself, so a gateway slower than that timeout keeps one request in flight forever and every
 * attempt times out again. On the phone webapp that showed up as nine `/api/ui-preferences` calls
 * during one session open, each stopping at exactly 10,000 ms, on a machine already at load 35 —
 * the client was adding the load it was waiting on.
 *
 * A failed read therefore pushes the next attempt out by `READ_BACKOFF_STEPS_MS` (10s, 30s, 60s,
 * then 60s for each further failure), and the first success clears the sequence. In-flight requests
 * are never stacked: callers share the pending promise instead of starting a second one.
 */

export const READ_BACKOFF_STEPS_MS = [10_000, 30_000, 60_000] as const

/**
 * Endpoints whose background reads back off after a failure. Exact paths on purpose: a failure on
 * `/api/config` must not silence `/api/config/schema`, and `/api/profiles` must not silence
 * `/api/profiles/sessions`.
 */
const BACKOFF_READ_PATHS: ReadonlySet<string> = new Set([
  '/api/config',
  '/api/config/defaults',
  '/api/desktop-plugins/list',
  '/api/gateway-connections',
  '/api/health',
  '/api/profiles',
  '/api/ui-preferences'
])

/** How long a read waits after `failures` consecutive failures (0 for none). */
export function readBackoffDelayMs(failures: number): number {
  if (failures <= 0) {
    return 0
  }

  return READ_BACKOFF_STEPS_MS[Math.min(failures, READ_BACKOFF_STEPS_MS.length) - 1]
}

/** One endpoint's failure state: how many attempts in a row failed, and when the next one may run. */
export class ReadBackoffGate {
  private blockedUntil = 0
  private failureCount = 0

  constructor(private readonly now: () => number = Date.now) {}

  get failures(): number {
    return this.failureCount
  }

  /** Milliseconds until the next attempt is allowed; 0 means now. */
  blockedForMs(): number {
    return Math.max(0, this.blockedUntil - this.now())
  }

  allows(): boolean {
    return this.blockedForMs() === 0
  }

  /** Record a failure and return the delay it earned. */
  fail(): number {
    this.failureCount += 1
    const delay = readBackoffDelayMs(this.failureCount)
    this.blockedUntil = this.now() + delay

    return delay
  }

  /** The endpoint answered: the sequence starts over. */
  succeed(): void {
    this.failureCount = 0
    this.blockedUntil = 0
  }
}

/** A read the gate refused: the same endpoint failed recently, so no request was made. */
export class ReadBackoffError extends Error {
  constructor(
    readonly path: string,
    readonly retryInMs: number
  ) {
    super(`${path} is backing off after a failure; retrying in ${Math.ceil(retryInMs / 1000)}s`)
    this.name = 'ReadBackoffError'
  }
}

const gates = new Map<string, ReadBackoffGate>()

/** The gate shared by every caller of one endpoint on one owner. */
export function readBackoffGate(key: string): ReadBackoffGate {
  let gate = gates.get(key)

  if (!gate) {
    gate = new ReadBackoffGate()
    gates.set(key, gate)
  }

  return gate
}

/**
 * The gate key for a request, or null when the endpoint does not back off. Scoped by connection and
 * profile like the in-flight map, so one backend's failure never silences another's reads.
 */
export function readBackoffKey(request: {
  connectionId?: null | string
  path: string
  profile?: null | string
}): null | string {
  const path = request.path.split('?')[0]

  if (!BACKOFF_READ_PATHS.has(path)) {
    return null
  }

  return `${request.connectionId ?? ''}\u0000${request.profile ?? ''}\u0000${path}`
}

/** Drop every gate's state (tests, and a deliberate reconnect that should start clean). */
export function resetReadBackoff(): void {
  gates.clear()
}
