import { isBrowserHostedDesktop } from './platform'

/**
 * Which reads may run, and in what order, when the tab is short on connections.
 *
 * A browser gives one origin about six connections. The webapp's boot fires dozens of reads at
 * once — status, health, config, profiles, skills, toolsets — and on a loaded gateway several of
 * them hang until their timeout. Those hanging reads then hold the connections the transcript needs,
 * so opening a session waits behind work nobody asked for. Measured on the phone webapp: one page
 * load fired 82 `/api/*` requests, several stuck at 30,000 ms, while a transcript read of the same
 * session never finished; the gateway itself answered `curl /api/status` in 0.284 s.
 *
 * So background reads are capped (`BACKGROUND_CONCURRENCY`) and every other read skips the queue
 * entirely: a transcript or session read never waits for a boot read to time out.
 *
 * The Webapp's boot also dials its socket first (`holdBackgroundReadsForBootDial`): the reads the
 * shell fires on mount wait for that dial instead of competing with it for the tab's connections.
 */


/** How many background reads may be in flight at once. */
export const BACKGROUND_CONCURRENCY = 2

/**
 * Reads the app makes on its own at boot and on a cadence. Exact paths, so a page the user opens
 * (skills, config) is only capped while it is one of these; `/api/sessions/...` never is.
 */
const BACKGROUND_READ_PATHS: ReadonlySet<string> = new Set([
  '/api/chat/workspaces',
  '/api/config',
  '/api/config/defaults',
  '/api/config/issues',
  '/api/config/schema',
  '/api/desktop-plugins/list',
  '/api/fs/default-cwd',
  '/api/gateway-connections',
  '/api/health',
  '/api/local-models/hardware',
  '/api/profiles',
  '/api/skills',
  '/api/status',
  '/api/tools/toolsets',
  '/api/ui-preferences'
])

/**
 * A read the app makes for itself: no user is waiting on this one. A foreground read is the
 * user's own (a pick re-reading the profile list): it is never background, so it neither joins
 * a shared in-flight read (which may predate the change it must see) nor queues for a slot.
 */
export function isBackgroundRead(request: {
  passive?: boolean
  path: string
  priority?: 'foreground'
}): boolean {
  if (request.priority === 'foreground') {
    return false
  }

  if (request.passive) {
    return true
  }

  return BACKGROUND_READ_PATHS.has(request.path.split('?')[0])
}

/** How long the gate holds when no dial ever starts (signed out, no backend). */
export const BOOT_DIAL_GATE_MS = 2_000

/**
 * Reads the browser boot itself awaits before it can dial the socket. The gate never holds these:
 * the dial depends on them, and holding one would stall the very boot it protects.
 */
const BOOT_CRITICAL_PATHS: ReadonlySet<string> = new Set(['/api/gateway-connections'])

let bootGate: null | Promise<void> = null
let openBootGate: null | (() => void) = null

/**
 * Hold the shell's background reads until the boot dials its socket (browser-hosted boot only).
 *
 * The Webapp's boot has one job the user is waiting on, the gateway socket inside a 15 s budget,
 * and dozens of reads that nobody is waiting on. On a phone the socket then lost that race and the
 * client said "Runtime not ready" while the gateway was healthy. Desktop boots are untouched: they
 * never call this, and it no-ops outside the browser host anyway.
 */
export function holdBackgroundReadsForBootDial(deadlineMs = BOOT_DIAL_GATE_MS): void {
  if (bootGate || !isBrowserHostedDesktop()) {
    return
  }

  bootGate = new Promise<void>(resolve => {
    openBootGate = resolve
  })
  // A boot that never dials must not hold the shell for good.
  setTimeout(releaseBackgroundReadsForBootDial, deadlineMs)
}

/** The boot is dialing its socket now: the shell's background reads may flow (two at a time). */
export function releaseBackgroundReadsForBootDial(): void {
  const open = openBootGate

  bootGate = null
  openBootGate = null
  open?.()
}

/**
 * Wait for the boot dial before this read starts. Returns at once for a non-background read, for a
 * read the boot itself awaits, and whenever no gate is held (every desktop boot, and the Webapp
 * after its dial).
 */
export function waitForBootDial(request: { path: string }): null | Promise<void> {
  if (!bootGate || BOOT_CRITICAL_PATHS.has(request.path.split('?')[0])) {
    return null
  }

  return bootGate
}

let active = 0
const waiting: Array<() => void> = []
const shared = new Map<string, Promise<unknown>>()
// Bumped by every reset: reads from before a reset release into the void instead of
// decrementing the new generation's counter (or handing their slot to a new waiter).
let generation = 0

function acquire(): null | Promise<void> {
  if (active < BACKGROUND_CONCURRENCY) {
    active += 1

    return null
  }

  return new Promise<void>(resolve => {
    waiting.push(resolve)
  })
}

function release(): void {
  const next = waiting.shift()

  if (next) {
    // The slot moves straight to the queued read; `active` stays as it is.
    next()

    return
  }

  active -= 1
}

/**
 * Run one read under the tab's budget: a background read waits for a free background slot, anything
 * else starts immediately.
 */
export async function runRead<T>(background: boolean, task: () => Promise<T>): Promise<T> {
  if (!background) {
    return task()
  }

  const readGeneration = generation
  const slot = acquire()

  if (slot) {
    await slot
  }

  try {
    return await task()
  } finally {
    // A reset while this read was queued or in flight already zeroed the counters and
    // drained the queue; releasing here would corrupt the new generation's budget.
    if (readGeneration === generation) {
      release()
    }
  }
}

/**
 * Share one in-flight read between callers that ask for the same thing at the same moment. A
 * background read has no single owner (health, status and preferences are each asked for by several
 * parts of the shell), so without this a boot can start the same read several times over.
 */
export function runSharedRead<T>(key: string, task: () => Promise<T>): Promise<T> {
  const existing = shared.get(key)

  if (existing) {
    return existing as Promise<T>
  }

  const pending = task().finally(() => {
    if (shared.get(key) === pending) {
      shared.delete(key)
    }
  })

  shared.set(key, pending)

  return pending
}

/** Background reads in flight, and how many are queued behind them (tests and diagnostics). */
export function backgroundReadState(): { active: number; queued: number } {
  return { active, queued: waiting.length }
}

/**
 * Drop the budget's state (tests). Safe to call with reads in flight: queued waiters are
 * resolved (their reads proceed) instead of being orphaned forever, and the generation
 * bump makes every pre-reset read's release a no-op for the new counters.
 */
export function resetReadPriority(): void {
  generation += 1
  active = 0
  const drained = waiting.splice(0)
  shared.clear()

  for (const resolve of drained) {
    resolve()
  }
}
