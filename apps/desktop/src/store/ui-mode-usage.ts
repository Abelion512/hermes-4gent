/**
 * How much each mode is used, counted on the machine that uses it.
 *
 * Appearance has two modes, `default` and `visual`, and the only way to know
 * which one earns its keep is to count. The count stays local: one small JSON
 * blob in the same storage the mode itself uses. Nothing leaves the machine,
 * and there is no network call anywhere in this file.
 *
 * A message counts once, in the mode it was first drawn in. Switching modes to
 * re-read an old turn therefore does not inflate either side.
 */
import { atom } from 'nanostores'

import { persistString, storedString } from '@/lib/storage'

import type { UiMode } from './ui-mode'

const KEY = 'hermes.desktop.ui-mode-usage.v1'

/** The window Appearance shows. Older days are dropped, not kept forever. */
export const USAGE_WINDOW_DAYS = 7

export type UiModeUsage = {
  /** Total messages per mode, for the life of the install. */
  messages: Record<UiMode, number>
  /** The last few days, newest last, one entry per day that saw traffic. */
  days: Array<{ day: string; messages: Record<UiMode, number> }>
  /** Ids already counted, so a message counts once even across a reload. */
  seen: string[]
}

/** How many message ids are remembered for the dedupe. */
const SEEN_LIMIT = 200

const emptyCounts = (): Record<UiMode, number> => ({ default: 0, visual: 0 })

export const emptyUsage = (): UiModeUsage => ({ days: [], messages: emptyCounts(), seen: [] })

/** Local calendar day, so "last 7 days" means the reader's days, not UTC's. */
export function dayKey(at: Date): string {
  const month = String(at.getMonth() + 1).padStart(2, '0')
  const day = String(at.getDate()).padStart(2, '0')

  return `${at.getFullYear()}-${month}-${day}`
}

function countsOf(value: unknown): Record<UiMode, number> {
  const raw = (value ?? {}) as Record<string, unknown>
  const read = (key: UiMode): number => {
    const n = raw[key]

    return typeof n === 'number' && Number.isFinite(n) && n > 0 ? Math.floor(n) : 0
  }

  return { default: read('default'), visual: read('visual') }
}

/** A stored blob, or an empty count. Anything unreadable counts as nothing. */
export function parseUsage(raw: string | null): UiModeUsage {
  if (!raw) {
    return emptyUsage()
  }

  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>
    const days = Array.isArray(parsed.days)
      ? parsed.days
          .map(entry => entry as Record<string, unknown>)
          .filter(entry => typeof entry.day === 'string')
          .map(entry => ({ day: entry.day as string, messages: countsOf(entry.messages) }))
      : []

    const seen = Array.isArray(parsed.seen)
      ? parsed.seen.filter((id): id is string => typeof id === 'string').slice(-SEEN_LIMIT)
      : []

    return { days, messages: countsOf(parsed.messages), seen }
  } catch {
    return emptyUsage()
  }
}

/** Keep only the window the reader can see, oldest dropped first. */
export function pruneUsage(usage: UiModeUsage, at: Date): UiModeUsage {
  const keep = new Set<string>()

  for (let back = 0; back < USAGE_WINDOW_DAYS; back += 1) {
    const day = new Date(at)
    day.setDate(day.getDate() - back)
    keep.add(dayKey(day))
  }

  return { days: usage.days.filter(entry => keep.has(entry.day)), messages: usage.messages, seen: usage.seen }
}

export function addMessage(usage: UiModeUsage, mode: UiMode, at: Date): UiModeUsage {
  const day = dayKey(at)
  const days = [...usage.days]
  const index = days.findIndex(entry => entry.day === day)
  const current = index >= 0 ? days[index].messages : emptyCounts()
  const next = { ...current, [mode]: current[mode] + 1 }

  if (index >= 0) {
    days[index] = { day, messages: next }
  } else {
    days.push({ day, messages: next })
  }

  return pruneUsage(
    { days, messages: { ...usage.messages, [mode]: usage.messages[mode] + 1 }, seen: usage.seen },
    at
  )
}

/** What Appearance prints: all-time totals and the window, per mode. */
export function usageSummary(
  usage: UiModeUsage,
  at: Date
): { total: Record<UiMode, number>; window: Record<UiMode, number> } {
  const window = emptyCounts()
  const keep = new Set<string>()

  for (let back = 0; back < USAGE_WINDOW_DAYS; back += 1) {
    const day = new Date(at)
    day.setDate(day.getDate() - back)
    keep.add(dayKey(day))
  }

  for (const entry of usage.days) {
    if (!keep.has(entry.day)) {
      continue
    }

    window.default += entry.messages.default
    window.visual += entry.messages.visual
  }

  return { total: usage.messages, window }
}

export const $uiModeUsage = atom<UiModeUsage>(
  typeof window === 'undefined' ? emptyUsage() : parseUsage(storedString(KEY))
)

if (typeof window !== 'undefined') {
  $uiModeUsage.listen(usage => persistString(KEY, JSON.stringify(usage)))
}

/** Count one message drawn in `mode`. Local only, never sent anywhere. */
export function recordUiModeMessage(mode: UiMode, at: Date = new Date()): void {
  $uiModeUsage.set(addMessage($uiModeUsage.get(), mode, at))
}

/**
 * Count one message, once. A message re-drawn after a mode switch or a reload
 * keeps its first mode, so neither side is inflated by re-reading history.
 */
export function recordUiModeMessageOnce(mode: UiMode, id: string, at: Date = new Date()): void {
  const usage = $uiModeUsage.get()

  if (!id || usage.seen.includes(id)) {
    return
  }

  const counted = addMessage(usage, mode, at)

  $uiModeUsage.set({ ...counted, seen: [...counted.seen, id].slice(-SEEN_LIMIT) })
}
