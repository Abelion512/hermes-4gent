import { atom, computed, type ReadableAtom } from 'nanostores'

import { type ProfileScope, profileScopeKey } from '@/api/client'
import { getSessionMessage } from '@/api/sessions'
import { reasoningTextFromDetails } from '@/lib/chat-messages/parts'
import type { SessionMessage } from '@/types/hermes'

export type ReasoningExpansionEntry =
  | { status: 'loading' }
  | { status: 'loaded'; text: string }
  | { status: 'error'; error: string }

const MAX_EXPANDED_ENTRIES = 64

const $reasoningExpansions = atom<Record<string, ReasoningExpansionEntry>>({})
const inFlight = new Map<string, Promise<string>>()
const keyOrder: string[] = []
// Bumped by every clear, so a request that started before it never writes into the reset cache.
let cacheGeneration = 0

/** Stable per-owner cache key for one stored row's reasoning. */
export function reasoningExpansionKey(sessionId: string, rowId: number, scope?: ProfileScope): string {
  return `${profileScopeKey(scope)}::${sessionId}::${rowId}`
}

/** Narrow selector for one row so loading one thought never re-renders its siblings. */
export function $reasoningExpansion(key: string | null): ReadableAtom<ReasoningExpansionEntry | undefined> {
  return computed($reasoningExpansions, map => (key ? map[key] : undefined))
}

function recordExpansionEntry(key: string, entry: ReasoningExpansionEntry) {
  const existingIdx = keyOrder.indexOf(key)

  if (existingIdx >= 0) {
    keyOrder.splice(existingIdx, 1)
  }

  keyOrder.push(key)

  const next = { ...$reasoningExpansions.get(), [key]: entry }

  while (keyOrder.length > MAX_EXPANDED_ENTRIES) {
    const oldest = keyOrder.shift()

    if (oldest && oldest !== key) {
      delete next[oldest]
    }
  }

  $reasoningExpansions.set(next)
}

/**
 * One stored row's reasoning, in the client's canonical precedence: the
 * backend's display copy first (commentary stripped), then the plain fields,
 * then the structured envelope.
 */
export function reasoningTextOf(message: SessionMessage): string {
  for (const value of [message.display_reasoning, message.reasoning, message.reasoning_content]) {
    if (typeof value === 'string' && value.trim()) {
      return value
    }
  }

  return reasoningTextFromDetails(message.reasoning_details)
}

/**
 * Fetch the reasoning of one history row on demand.
 *
 * A transcript page ships without reasoning (the gateway drops it unless the
 * caller asks), so a row's Thinking block starts empty and asks for its own
 * row when the reader opens it. Single-flight per (scope, session, rowId) and
 * cached in `$reasoningExpansions`, so opening, closing and reopening a block
 * makes one request and a later transcript refresh never empties it again.
 */
export async function loadRowReasoning(sessionId: string, rowId: number, scope?: ProfileScope): Promise<string> {
  const key = reasoningExpansionKey(sessionId, rowId, scope)
  const existing = $reasoningExpansions.get()[key]

  if (existing?.status === 'loaded') {
    return existing.text
  }

  const running = inFlight.get(key)

  if (running) {
    return running
  }

  recordExpansionEntry(key, { status: 'loading' })
  const generation = cacheGeneration

  const request: Promise<string> = getSessionMessage(sessionId, rowId, scope)
    .then(response => {
      const text = reasoningTextOf(response.message)

      if (generation === cacheGeneration) {
        if (text.trim()) {
          recordExpansionEntry(key, { status: 'loaded', text })
        } else {
          // An envelope this client cannot read, or a row whose thought changed after the marker was
          // written. Caching it as `loaded` would leave the block empty for good, with no Retry, so
          // it stays an error the next open can retry.
          recordExpansionEntry(key, { error: 'the stored row carries no readable reasoning', status: 'error' })
        }
      }

      return text
    })
    .catch((err: unknown) => {
      if (generation === cacheGeneration) {
        const message = err instanceof Error ? err.message : String(err || 'Failed to load reasoning')
        recordExpansionEntry(key, { error: message, status: 'error' })
      }

      throw err
    })
    .finally(() => {
      if (inFlight.get(key) === request) {
        inFlight.delete(key)
      }
    })

  inFlight.set(key, request)

  return request
}

/** Drop cached reasoning on gateway switch or test teardown. */
export function clearReasoningExpansions() {
  cacheGeneration += 1
  inFlight.clear()
  keyOrder.length = 0
  $reasoningExpansions.set({})
}
