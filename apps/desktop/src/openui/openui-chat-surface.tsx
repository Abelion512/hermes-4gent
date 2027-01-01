/**
 * One chat card drawn by OpenUI.
 *
 * The transcript hands a `::ui` card to this component when the switch is on
 * (`openui-chat.ts` builds the program). The renderer is the same
 * `@openuidev/intelligent-ui-library` the gallery draws with, reached through
 * `loadGalleryParts`, so the chat and the gallery can never drift into two
 * different libraries.
 *
 * Three behaviours matter more than the drawing itself:
 *
 *  - A card is never lost. While the chunk loads the wrapper says `loading`; a
 *    chunk that fails, or a program the library rejects, draws the source prose
 *    the caller preserved, so the reader still gets the answer they were sent.
 *  - An answer goes to the chat that owns the card. `@ToAssistant` arrives as a
 *    `continue_conversation` action; it is submitted through the owning session's
 *    composer (the same fail-closed route the transcript uses), and a refusal
 *    is said on screen instead of swallowed.
 *  - The DOM says who drew the card (`data-openui`), so a screenshot test can
 *    count OpenUI cards against baseline ones without guessing.
 */
import { host } from '@hermes/plugin-sdk'
import { type ComponentType, createElement, type ReactNode, useEffect, useRef, useState } from 'react'

import { loadGalleryParts, resetGalleryParts } from './intelligent-ui-surface'
import { unescapeLangStrings } from './lang-escapes'
import { messageOf } from './message-of'
import { CardRowRails } from './openui-card-rail'

type Parts = Awaited<ReturnType<typeof loadGalleryParts>>

export type OpenUiChatSurfaceProps = {
  /** The OpenUI Lang program, from `openUiLangForCard`. */
  lang: string
  /** The card kind, for the DOM and for the picture's name. */
  kind: string
  /** The chat that owns the card; a submit is addressed to it and to nothing else. */
  sessionId: null | string
  /** The source prose, drawn when the library cannot draw this card. */
  fallback: ReactNode
  /**
   * A host that wants the card's actions for itself. Returning true means the
   * event is handled and the composer is left alone - the clarify card answers
   * its tool call that way, instead of sending the answer as a new turn.
   */
  onAction?: (event: { humanFriendlyMessage?: string; params?: Record<string, unknown>; type: string }) => boolean
  /**
   * How long one attempt to load the drawing chunk may take. An import that never settles is
   * abandoned at this point and retried once; the host can raise it on a slow link.
   */
  loadTimeoutMs?: number
}

/** One attempt at the drawing chunk: the import, or a failure once the deadline passes. */
function withDeadline<T>(work: Promise<T>, ms: number): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`the drawing library did not load within ${ms}ms`)), ms)

    work.then(
      value => {
        clearTimeout(timer)
        resolve(value)
      },
      error => {
        clearTimeout(timer)
        reject(error)
      }
    )
  })
}

/** One attempt's budget. A local chunk normally arrives in well under a second. */
const DEFAULT_LOAD_TIMEOUT_MS = 5000

/** Why a load failed, as a line that is never empty: an empty reason reads as "no reason". */
function describeLoadFailure(error: unknown): string {
  const text = error instanceof Error ? `${error.name}: ${error.message}`.trim() : String(error ?? '').trim()

  return text === '' || text === ':' || text === 'Error:' ? 'the drawing library did not load' : text
}

export function OpenUiChatSurface({
  fallback,
  kind,
  lang,
  loadTimeoutMs = DEFAULT_LOAD_TIMEOUT_MS,
  onAction,
  sessionId
}: OpenUiChatSurfaceProps): ReactNode {
  const [parts, setParts] = useState<Parts | null>(null)
  // Two failures, kept apart: the drawing chunk never arrived (`unavailable`), or the library
  // refused the program (`rejected`). They are different things to a reader and to a bug report.
  const [loadFailed, setLoadFailed] = useState(false)
  const [rejected, setRejected] = useState(false)
  const [errors, setErrors] = useState<string[]>([])
  const [dropped, setDropped] = useState<string[]>([])
  const [refused, setRefused] = useState(false)
  const rootRef = useRef<HTMLDivElement | null>(null)
  // A chunk that failed to load is fetched again once: `loadGalleryParts` forgets a rejection, so
  // the second call is a real attempt rather than the same rejected promise. Under a loaded CI
  // machine the first import can lose its race with the shard's timeout, and a card that gave up on
  // one slow import stayed a fallback for the life of the mount.
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let alive = true

    void withDeadline(loadGalleryParts(), loadTimeoutMs).then(
      next => {
        if (alive) {
          setParts(next)
        }
      },
      (error: unknown) => {
        if (!alive) {
          return
        }

        // Drop the cache on both failures, not only on a rejection: an import that never settled is
        // still the promise every later caller would wait on, so a retry without this waits forever.
        resetGalleryParts()

        // One retry first: the reason from a failure the retry may fix is noise, so it is recorded
        // only when the second attempt fails too.
        if (attempt < 1) {
          setAttempt(current => current + 1)

          return
        }

        // The reason belongs in the DOM. Without it a card that could not load looks exactly like
        // one the library rejected, and a failed run leaves nothing to diagnose.
        setErrors(previous => [...previous, describeLoadFailure(error)])
        setLoadFailed(true)
      }
    )

    return () => {
      alive = false
    }
  }, [attempt, loadTimeoutMs])

  // A refused statement costs its own line, not the card: what is left is drawn
  // again. Only when nothing is left (or the chunk never arrived) does the
  // source prose stand in, with the library's own words kept in the DOM.
  const kept = lang
    .split('\n')
    .filter(line => line.trim() !== '')
    .filter(line => !dropped.includes(line))

  if (loadFailed || rejected || kept.length === 0) {
    return createElement(
      'div',
      {
        'data-openui': loadFailed ? 'unavailable' : 'rejected',
        'data-openui-kind': kind,
        'data-openui-error': errors.join(' | ')
      },
      fallback
    )
  }

  if (!parts) {
    return createElement('div', { 'data-openui': 'loading', 'data-openui-kind': kind })
  }

  // Everything that is not the assistant hand-off belongs to the library's own
  // action runner (the copy action, and whatever the package ships next), which
  // `loadGalleryParts` already wraps: this module never imports the packages
  // itself, so a flag-off app never loads them.
  const handleAction = (event: { humanFriendlyMessage?: string; params?: Record<string, unknown>; type: string }) => {
    if (onAction?.(event)) {
      return
    }

    if (event.type !== 'continue_conversation') {
      parts.onAction(event as never)

      return
    }

    const text = messageOf(event)

    if (text.trim() && !host.composer.submit(sessionId, text)) {
      setRefused(true)
    }
  }

  // Visual is light for now, by the owner's decision: the reference app's chat is
  // light, and matching it is how this pass gets judged. The dark scheme is kept
  // in `lang-theme.ts` and comes back as its own patch, not deleted here.
  const mode = 'light'

  return createElement(
    'div',
    {
      className: 'hermes-openui-chat',
      'data-openui': 'card',
      'data-openui-kind': kind,
      // Paired with `CardRowRails` at the end of this subtree; the CSS that gives
      // a three-card row its floor and hides its scrollbar only applies here.
      'data-openui-rail-host': '',
      ref: rootRef,
      style: { position: 'relative' }
    },
    // The theme wrapper is what keeps the library's own palette and the app's text
    // colour from mixing: without it the card is a white panel of pale grey words.
    createElement(
      parts.ThemeProvider,
      { darkTheme: parts.theme, lightTheme: parts.theme, mode },
      createElement(parts.Renderer as unknown as ComponentType<Record<string, unknown>>, {
        key: `${kind}:${dropped.length}`,
        library: parts.library,
        onAction: handleAction,
        onError: (reported: Array<{ message?: string }>) => {
          const messages = reported.map(entry => entry.message ?? String(entry)).filter(message => message.trim() !== '')

          // A report with nothing in it is not a refusal. The library calls this with an empty list
          // while it settles, and treating that as fatal turned a card that was still drawing into a
          // fallback whose reason was the empty string — the failure that took the ui shard down.
          if (messages.length === 0) {
            return
          }

          setErrors(messages)

          // One statement per round: a component the library refuses costs its own
          // line and the rest of the card still draws. The line to drop is the one
          // that names the refused component; a report that names nothing in this
          // program is not one of its statements, so every line stays and the card
          // is not traded for prose over a refusal that belongs elsewhere.
          const named = messages.map(message => /component "([^"]+)"/.exec(message)?.[1]).find(Boolean)
          // Matched as a component call, not a substring: `Card` must not claim a `CardRow(` line.
          const escaped = named?.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') ?? ''
          const call = named ? new RegExp(`(^|[^\\w])${escaped}\\s*\\(`) : null
          const index = call ? kept.findIndex(line => call.test(line)) : -1

          if (index < 0) {
            return
          }

          setDropped(current => (current.includes(kept[index]) ? current : [...current, kept[index]]))

          if (kept.length <= 1) {
            setRejected(true)
          }
        },
        // Escapes the program wrote inside its strings are characters by now, so a
        // `\n` in a reference program is a line break instead of two visible letters.
        // The quote and backslash escapes stay as written: this text goes back to the parser, and an
        // unescaped quote ends the string it sits in (`Markdown("say "hi"")` is not a program).
        response: unescapeLangStrings(kept.join('\n'), { keepQuoteEscapes: true })
      })
    ),
    refused
      ? createElement(
          'p',
          { 'data-openui': 'refused', style: { font: '12px ui-sans-serif, system-ui', margin: '4px 0 0' } },
          'Jawaban tidak terkirim: chat pemilik kartu tidak tersedia.'
        )
      : null,
    createElement(CardRowRails, { containerRef: rootRef })
  )
}