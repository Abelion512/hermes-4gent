import type { CronJob, CronRunPreview } from '@/hermes'

// Which run setups the person has already looked at, per routine on one machine. Scoped in the key
// by connection, agent (profile) and routine id: the same id on another agent or machine is a
// different routine. Only the digest is kept, never the setup itself.
const STORAGE_KEY = 'hermes:routines:run-reviewed:v1'
const KEY_SEP = '\u0000'

export const reviewKey = (connectionId: null | string, job: Pick<CronJob, 'id' | 'profile'>) =>
  `${connectionId ?? ''}${KEY_SEP}${job.profile ?? ''}${KEY_SEP}${job.id}`

function readReviewed(): Record<string, string> {
  try {
    const parsed: unknown = JSON.parse(window.localStorage.getItem(STORAGE_KEY) ?? '{}')

    return parsed && typeof parsed === 'object' ? (parsed as Record<string, string>) : {}
  } catch {
    return {}
  }
}

function writeReviewed(reviewed: Record<string, string>): void {
  try {
    if (Object.keys(reviewed).length) {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(reviewed))
    } else {
      window.localStorage.removeItem(STORAGE_KEY)
    }
  } catch {
    // Storage full or blocked: the next Run now asks again, which is the safe side.
  }
}

export function reviewedDigest(key: string): null | string {
  return readReviewed()[key] ?? null
}

export function rememberReviewed(key: string, digest: string): void {
  writeReviewed({ ...readReviewed(), [key]: digest })
}

// A key is connection \0 profile \0 routine id.
const keyConnection = (key: string) => key.split(KEY_SEP)[0] ?? ''
const keyProfile = (key: string) => key.split(KEY_SEP)[1] ?? ''

const profileName = (profile: string) => profile.trim() || 'default'
const connectionName = (connectionId: string) => connectionId.trim() || 'local'
const isLocalConnection = (connectionId: string) => !connectionId.trim() || connectionId.trim() === 'local'

function withProfile(key: string, profile: string): string {
  const [connection = '', , ...rest] = key.split(KEY_SEP)

  return [connection, profile, ...rest].join(KEY_SEP)
}

function keepReviewed(keep: (key: string) => boolean): void {
  const reviewed = readReviewed()
  const kept = Object.fromEntries(Object.entries(reviewed).filter(([key]) => keep(key)))

  if (Object.keys(kept).length !== Object.keys(reviewed).length) {
    writeReviewed(kept)
  }
}

/** Rename counterpart: a renamed profile keeps its remembered reviews on this machine. Only local
 *  connection keys move; a remote gateway's rename executes there. */
export function migrateRunReviewedForProfile(oldProfile: string, newProfile: string): void {
  const from = profileName(oldProfile)
  const to = profileName(newProfile)

  if (from === to) {
    return
  }

  const reviewed = readReviewed()
  const moved: Record<string, string> = {}

  for (const [key, digest] of Object.entries(reviewed)) {
    moved[
      isLocalConnection(keyConnection(key)) && profileName(keyProfile(key)) === from ? withProfile(key, to) : key
    ] = digest
  }

  writeReviewed(moved)
}

/** Delete counterpart: a deleted profile leaves no remembered reviews on its machine. */
export function dropRunReviewedForProfile(profile: string, connectionId?: null | string): void {
  const name = profileName(profile)
  const owner = connectionName(connectionId ?? '')

  keepReviewed(key => !(profileName(keyProfile(key)) === name && connectionName(keyConnection(key)) === owner))
}

/**
 * Whether Run now shows what the run will do before it starts. Always for a paused routine (it may
 * not have run in a while, and the run is an extra one) and for a run the scheduler would refuse;
 * otherwise only before the first manual run of this setup, unless its last scheduled run already
 * ran with exactly this setup (the extra run then does what the schedule already does).
 */
export function needsRunReview(preview: CronRunPreview, reviewed: null | string): boolean {
  if (!preview.manifest || preview.paused) {
    return true
  }

  if (reviewed === preview.manifest.digest) {
    return false
  }

  return preview.matches_last_scheduled !== true
}
