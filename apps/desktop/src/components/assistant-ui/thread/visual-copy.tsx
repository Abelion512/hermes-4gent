/**
 * Copy, in the Visual transcript's own voice.
 *
 * Two surfaces ask for it: the answer's footer, and every code block the
 * transcript draws while Appearance is Visual. Both are the app's one copy
 * primitive — `CopyButton` — wearing the same words in its tooltip and its
 * accessible name: "Copy" at rest, "Copied" for a moment after a copy. A reader
 * who copies an answer and a reader who copies a fence therefore get the same
 * confirmation in the same words, which is the whole point of the surface. The
 * button itself stays a glyph: one control per surface, no permanent label
 * taking a line of the answer it copies.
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
        // One glyph, not a word: the answer already says everything it has to say, and a permanent
        // label on every message spends the reader's attention on the control instead. The words
        // live in the tooltip and the accessible name, and the glyph turns into a check while the
        // confirmation lasts, then back.
        'size-6 justify-center gap-0 rounded-md p-0 text-muted-foreground transition hover:bg-accent/60 hover:text-foreground data-[copy-status=copied]:scale-110 data-[copy-status=copied]:text-foreground data-[copy-status=error]:text-destructive',
        className
      )}
      label={label ?? t.common.copy}
      onCopied={onCopied}
      showLabel={false}
      text={text}
    />
  )
}

/** The card's lines, in document order, one entry per text node. */
function collectLines(node: Node, lines: string[]): void {
  if (node.nodeType === Node.TEXT_NODE) {
    const text = node.textContent?.trim()

    if (text) {
      lines.push(text)
    }

    return
  }

  if (!(node instanceof HTMLElement) || node.tagName === 'SCRIPT' || node.tagName === 'STYLE') {
    return
  }

  if (node.tagName === 'BUTTON' || node.getAttribute('role') === 'button') {
    return
  }

  for (const child of Array.from(node.childNodes)) {
    collectLines(child, lines)
  }
}

/** The card's visible words for the message `messageId`, or `fallback` when that
 *  message carries no card. Read node by node and joined with a space: the card's
 *  lines are separate elements with no whitespace between them in the DOM, so
 *  `textContent` alone welds them together ("Kopi BragaBuka 07.00"). Buttons go:
 *  their labels are controls, not answer. */
export function cardAnswerText(messageId: string, fallback: string): string {
  if (typeof document === 'undefined') {
    return fallback
  }

  const quoted = messageId.replace(/["\\]/g, '\\$&')
  const card = document.querySelector(`[data-message-id="${quoted}"]`)?.querySelector('[data-openui="card"]')

  if (!card) {
    return fallback
  }

  const lines: string[] = []

  collectLines(card, lines)

  const text = lines.join(' ').replace(/\s+/g, ' ').trim()

  return text || fallback
}
