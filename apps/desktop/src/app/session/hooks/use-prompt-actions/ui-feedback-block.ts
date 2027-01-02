/**
 * `/ui`'s answer as the block a transcript row shows.
 *
 * The gateway sends a verdict as one line, `/ui stats` as three prose blocks, and `/ui list` as a
 * table of up to ten rows. The table is the only one that needs shaping: the header names each
 * column, and every column but the last is padded to its widest cell so the separator stays in one
 * place down the block — which is what makes it readable at a phone's width.
 */

/** The order `_list_lines` writes its fields in (`tui_gateway/ui_feedback.py`). */
export const UI_FEEDBACK_COLUMNS = ['waktu', 'verdict/tag', '#', 'status', 'owner/ref', 'catatan'] as const

/** What the gateway joins `/ui list`'s fields with. */
const SEPARATOR = ' · '
const COLUMN_COUNT = UI_FEEDBACK_COLUMNS.length
/** The trailing "ditutup <stamp>" column rides in the note: it belongs to the same cell visually. */
const LAST = COLUMN_COUNT - 1

/** One list line cut into cells. A note may itself hold " · ", so it takes everything after column 5. */
function cells(line: string): string[] {
  const parts = line.split(SEPARATOR)

  if (parts.length <= COLUMN_COUNT) {
    return [...parts, ...Array.from({ length: COLUMN_COUNT - parts.length }, () => '')]
  }

  return [...parts.slice(0, LAST), parts.slice(LAST).join(SEPARATOR)]
}

/**
 * The block to render for one `/ui` answer: a padded, headed table for a multi-row list, and the
 * gateway's own lines untouched for a single verdict or for stats, whose three blocks are prose.
 */
export function uiFeedbackBlock(lines: readonly string[], action: string): string {
  const rows = lines.map(line => line.trim()).filter(Boolean)

  if (!rows.length) {
    return ''
  }

  if (action !== 'list' || rows.length < 2) {
    return rows.join('\n')
  }

  const table = rows.map(cells)
  const widths = UI_FEEDBACK_COLUMNS.map((_, index) =>
    index === LAST ? 0 : Math.max(...table.map(row => row[index].length))
  )
  const pad = (row: readonly string[]) =>
    row
      .map((cell, index) => (index === LAST ? cell : cell.padEnd(widths[index])))
      .join(SEPARATOR)
      .trimEnd()

  return [pad(UI_FEEDBACK_COLUMNS), ...table.map(pad)].join('\n')
}

/** The shape `prompt.submit` answers a `/ui` command with. */
export type UiFeedbackAnswer = { action?: string; lines?: string[]; text?: string }

/** The whole answer: `lines` when the gateway sent them, `text` only for an older gateway. */
export function uiFeedbackLines(answer: UiFeedbackAnswer | undefined): string[] {
  return answer?.lines?.length ? answer.lines : answer?.text ? [answer.text] : []
}
