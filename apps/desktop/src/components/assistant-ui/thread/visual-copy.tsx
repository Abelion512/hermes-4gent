/**
 * Copy, in the Visual transcript's own voice.
 *
 * Two surfaces ask for it: the answer's footer, and every code block the
 * transcript draws while Appearance is Visual. Both are the app's one copy
 * primitive — `CopyButton` — wearing the words the Intelligent UI library's own
 * `Code` block uses: "Copy" at rest, "Copied" for a moment after a copy. A
 * reader who copies an answer and a reader who copies a fence therefore get the
 * same confirmation in the same words, which is the whole point of the surface.
 *
 * Nothing here writes to the clipboard itself. `CopyButton` already owns the one
 * path (Electron IPC → Clipboard API → selection copy), its failure state and
 * its reset timer; a second writer is how two copy controls start disagreeing
 * about what is on the clipboard.
 *
 * ## What Copy copies
 *
 * The words the reader can see, read when they click, not when the footer
 * rendered. An answer the transcript draws as an OpenUI Lang card copies as the
 * card's own text, not as the program that drew it: `root = Card(title: "Halo")`
 * pasted into a message says nothing to the person reading it, while the card's
 * "Halo" is the answer they were shown. The card's controls are dropped on the
 * way out — a button's label is not part of the answer. A message with no card
 * copies its own text.
 */
import { CopyButton } from '@/components/ui/copy-button'
import { useI18n } from '@/i18n'
import { cn } from '@/lib/utils'

/** Stable hook for tests and screenshots; the class also carries the styling. */
export const VISUAL_COPY_CLASS = 'visual-copy'

export type VisualCopyProps = {
  className?: string
  /** What a screen reader hears, and the words shown while idle. */
  label?: string
  onCopied?: () => void
  /** Read at click time, so a streaming answer copies what is on screen now. */
  text: string | (() => Promise<string> | string)
}

export function VisualCopy({ className, label, onCopied, text }: VisualCopyProps) {
  const { t } = useI18n()

  return (
    <CopyButton
      appearance="inline"
      className={cn(
        VISUAL_COPY_CLASS,
        'h-6 gap-1 rounded-md px-2 text-xs text-muted-foreground hover:bg-accent/60 hover:text-foreground',
        className
      )}
      label={label ?? t.common.copy}
      onCopied={onCopied}
      showLabel
      text={text}
    />
  )
}

/** The card's visible words for the message `messageId`, or `fallback` when that
 *  message carries no card. Buttons go: their labels are controls, not answer. */
export function cardAnswerText(messageId: string, fallback: string): string {
  if (typeof document === 'undefined') {
    return fallback
  }

  const quoted = messageId.replace(/["\\]/g, '\\$&')
  const root = document.querySelector(`[data-message-id="${quoted}"]`)
  const card = root?.querySelector('[data-openui="card"]')

  if (!card) {
    return fallback
  }

  const readable = card.cloneNode(true) as HTMLElement

  for (const control of Array.from(readable.querySelectorAll('button, [role="button"], script, style'))) {
    control.remove()
  }

  const text = (readable.textContent ?? '').replace(/\s+/g, ' ').trim()

  return text || fallback
}
