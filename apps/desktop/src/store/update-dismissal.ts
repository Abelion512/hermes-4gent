/**
 * "Maybe later" is remembered per target and per version.
 *
 * A dismissal is not a snooze on a timer: it names the version the owner said no
 * to, so the same update never asks twice - even after a gateway restart, which
 * is what used to bring the dialog back - while a genuinely newer version asks
 * again. Nothing here hides an update the owner has not seen: the key is the
 * version the card was offering.
 */
import { persistString, storedString } from '@/lib/storage'

const KEY = 'hermes.desktop.update-dismissed.v1'

export type DismissTarget = 'backend' | 'client'

type Dismissals = Partial<Record<DismissTarget, string>>

function read(): Dismissals {
  if (typeof window === 'undefined') {
    return {}
  }

  try {
    const raw = storedString(KEY)

    if (!raw) {
      return {}
    }

    const parsed: unknown = JSON.parse(raw)

    return parsed && typeof parsed === 'object' ? (parsed as Dismissals) : {}
  } catch {
    return {}
  }
}

function write(value: Dismissals): void {
  if (typeof window === 'undefined') {
    return
  }

  persistString(KEY, JSON.stringify(value))
}

/** The version a status offers, or null when it names none. */
export function offeredVersion(
  status: { latestTag?: null | string; sourceVersion?: null | string; targetSha?: null | string } | null
): null | string {
  if (!status) {
    return null
  }

  return status.targetSha?.trim() || status.latestTag?.trim() || status.sourceVersion?.trim() || null
}

/** True only for the exact version that was dismissed; a new version asks again. */
export function isUpdateDismissed(target: DismissTarget, version: null | string): boolean {
  if (!version) {
    return false
  }

  return read()[target] === version
}

export function dismissUpdate(target: DismissTarget, version: null | string): void {
  if (!version) {
    return
  }

  write({ ...read(), [target]: version })
}

/** Drop a target's dismissal - used when the owner asks to see the update again. */
export function clearDismissal(target: DismissTarget): void {
  const next = read()

  delete next[target]
  write(next)
}
