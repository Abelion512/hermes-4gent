/**
 * The backend's release date, remembered without ever waiting for it.
 *
 * The update check must never be held by the status source (a stalled socket, a
 * test double that never settles, a backend mid-restart). So nothing here is
 * awaited and nothing is timed: a read is started, and its answer is kept for
 * the next check. Until one arrives the date is simply unknown, which the check
 * reads as "cannot be compared" rather than as a reason to claim an update.
 */
export type StatusLike = { release_date?: null | string }

let cached: null | string = null

/** The last release date a status read actually delivered, or null. */
export function cachedReleaseDate(): null | string {
  return cached
}

/** Start a read; keep whatever it delivers, ignore whatever it does not. */
export function rememberReleaseDate(read: () => Promise<null | StatusLike | undefined>): void {
  let pending: Promise<null | StatusLike | undefined>

  try {
    pending = read()
  } catch {
    // A read that cannot even start (no bridge, no transport) is simply unknown.
    // It must never throw into the update check, which would report the whole
    // check as failed instead of "cannot be compared".
    return
  }

  void Promise.resolve(pending)
    .then(
      status => {
        const date = status?.release_date ?? null

        if (date) {
          cached = date
        }
      },
      () => undefined
    )
    .catch(() => undefined)
}

/** Test seam: forget what was remembered. */
export function forgetReleaseDate(): void {
  cached = null
}
