/**
 * The backend's release date, read without ever holding the update lane.
 *
 * The update check must finish even when the status source hangs (a stalled
 * socket, a test double that never settles, a backend mid-restart). A read that
 * runs past the deadline is simply unknown: the check then reports "cannot be
 * compared" instead of waiting - a check that never returns is worse than one
 * that admits it could not tell.
 */
export type StatusLike = { release_date?: null | string }

export function releaseDateWithin(
  ms: number,
  read: () => Promise<null | StatusLike | undefined>
): Promise<null | string> {
  return new Promise(resolve => {
    let settled = false

    const finish = (value: null | string) => {
      if (settled) {
        return
      }

      settled = true
      clearTimeout(timer)
      resolve(value)
    }

    const timer = setTimeout(() => finish(null), ms)

    void read().then(
      status => finish(status?.release_date ?? null),
      () => finish(null)
    )
  })
}
