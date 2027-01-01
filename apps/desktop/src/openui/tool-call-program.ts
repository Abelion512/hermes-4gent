/**
 * A tool call as an OpenUI Lang program.
 *
 * Visual mode draws the transcript's tool rows with the Intelligent UI
 * library's own primitives (the reference app's `Card`, `Row`, `Text`, `Badge`),
 * the same vocabulary every answer card is written in. The library ships no
 * tool component, so the card is composed: a row of icon, the call's own title,
 * its arguments on one line, and the state as a badge.
 *
 * Pure on purpose: nothing here imports an OpenUI package, so the flag-off
 * path, the unit tests and a build without the packages installed never pull
 * the renderer into the graph.
 *
 * Two rules, the same ones `openui-chat.ts` keeps:
 *
 *  - The card's words are the shell's words. A title is capped, an argument
 *    line is clipped to one line, and nothing is invented: a call without
 *    arguments gets no argument line, and a state the caller did not name gets
 *    no badge.
 *  - A row this module cannot describe returns null, so the caller draws its
 *    native row instead. A tool row is never lost to a translation gap.
 */
import { literal } from './openui-chat'

/** How a call stands, in the three words the card can colour. */
export type ToolCallState = 'done' | 'error' | 'running'

export type ToolCallCard = {
  /** The row's own title, e.g. "Ran bash". */
  title: string
  /** The call's arguments, already summarized into one line by `toolCallDetail`. */
  detail: string
  /** The state, which decides the badge's colour and icon. */
  state: ToolCallState
  /** The state's word, already translated by the caller. */
  stateLabel: string
  /** Settled facts beside the state: a duration, a count. Empty for none. */
  meta?: string
}

/** One line each: a title is a row label, an argument line is a glance. */
export const TOOL_TITLE_MAX = 120
export const TOOL_DETAIL_MAX = 160
export const TOOL_META_MAX = 48

/** A title that had to be cut says so. */
const CLIP_MARK = '\u2026'

function clip(value: string, max: number): string {
  const text = value.replace(/\s+/g, ' ').trim()

  return text.length <= max ? text : `${text.slice(0, max - 1).trimEnd()}${CLIP_MARK}`
}

/** The badge and icon a state draws as. The word itself always stays on screen. */
export function stateLook(state: ToolCallState): { color: string; icon: string } {
  if (state === 'done') {
    return { color: 'success', icon: 'check' }
  }
  if (state === 'error') {
    return { color: 'danger', icon: 'x' }
  }

  return { color: 'info', icon: 'loader-circle' }
}

/** A value as the one short word an argument line can hold. */
function briefValue(value: unknown): string {
  if (value === null || value === undefined) {
    return ''
  }
  if (typeof value === 'string') {
    return value
  }
  if (typeof value === 'number' || typeof value === 'boolean') {
    return String(value)
  }
  if (Array.isArray(value)) {
    return value.map(entry => briefValue(entry)).filter(Boolean).join(', ')
  }

  try {
    return JSON.stringify(value)
  } catch {
    return ''
  }
}

/**
 * A call's arguments as one line: the first entries of an object as `key: value`,
 * a bare string as itself, anything else as its JSON. Two entries, because a
 * third stops being glanceable at chat width.
 */
export function toolCallDetail(args: unknown): string {
  if (args === null || args === undefined) {
    return ''
  }
  if (typeof args !== 'object' || Array.isArray(args)) {
    return clip(briefValue(args), TOOL_DETAIL_MAX)
  }

  const entries = Object.entries(args as Record<string, unknown>)
    .map(([key, value]) => [key, briefValue(value).replace(/\s+/g, ' ').trim()] as const)
    .filter(([, value]) => Boolean(value))
    .slice(0, 2)
    .map(([key, value]) => `${key}: ${value}`)

  return clip(entries.join(' · '), TOOL_DETAIL_MAX)
}

/**
 * The card: `Card` around a header row (icon, title, state) and the argument
 * line. `soft` and the demo's own padding are the summary panel's look, which is
 * what a one-glance row is.
 */
export function toolCallLang(card: ToolCallCard): string | null {
  const title = clip(card.title, TOOL_TITLE_MAX)

  if (!title) {
    return null
  }

  const look = stateLook(card.state)
  const meta = card.meta ? clip(card.meta, TOOL_META_MAX) : ''
  const detail = card.detail ? clip(card.detail, TOOL_DETAIL_MAX) : ''
  const stateLabel = clip(card.stateLabel, TOOL_META_MAX)

  const head = [
    'Icon("wrench", "sm", "muted")',
    `Text(${literal(title)}, "sm", null, "semibold")`,
    'Spacer()',
    meta ? `Text(${literal(meta)}, "xs", "muted", null, false, false, true)` : '',
    stateLabel ? `Badge(${literal(stateLabel)}, "${look.color}", "${look.icon}")` : ''
  ].filter(Boolean)

  const lines = [
    `root = Card([head${detail ? ', args' : ''}], "soft", 2, 3)`,
    `head = Row([${head.join(', ')}], 2, "center")`
  ]

  if (detail) {
    // One line: a tool's arguments are a glance, and the drawer below still has
    // the whole payload.
    lines.push(`args = Text(${literal(detail)}, "xs", "muted", null, false, false, false, 1)`)
  }

  return lines.join('\n')
}

/** One delegated child: its goal, and the state it is in. */
export type DelegateCardRow = {
  goal: string
  state: ToolCallState
  stateLabel: string
}

export type DelegateCard = {
  /** The call's own title, e.g. "Delegated 2 tasks". */
  title: string
  /** How many children have settled, of how many. */
  progress: string
  rows: readonly DelegateCardRow[]
}

/** The most children a card lists before it says how many it is not showing. */
export const DELEGATE_ROWS_MAX = 6

/**
 * A `delegate_task` call as the fan-out it is: one card, one row per child, each
 * with its own state. The goal is the user's own words, so it is capped, never
 * rewritten.
 */
export function delegateLang(card: DelegateCard): string | null {
  const title = clip(card.title, TOOL_TITLE_MAX)
  const rows = card.rows.slice(0, DELEGATE_ROWS_MAX)

  if (!title || rows.length === 0) {
    return null
  }

  const hidden = card.rows.length - rows.length
  const progress = card.progress ? clip(card.progress, TOOL_META_MAX) : ''

  const head = [
    'Icon("git-fork", "sm", "muted")',
    `Text(${literal(title)}, "sm", null, "semibold")`,
    'Spacer()',
    progress ? `Badge(${literal(progress)}, "neutral")` : ''
  ].filter(Boolean)

  const lines = [
    `root = Card([head, tasks${hidden > 0 ? ', more' : ''}], "soft", 2, 3)`,
    `head = Row([${head.join(', ')}], 2, "center")`,
    `tasks = Col([${rows.map((_, index) => `t${index}`).join(', ')}], 2)`
  ]

  rows.forEach((row, index) => {
    const look = stateLook(row.state)
    const goal = clip(row.goal, TOOL_TITLE_MAX)
    const stateLabel = clip(row.stateLabel, TOOL_META_MAX)

    lines.push(
      `t${index} = Row([Icon("${look.icon}", "sm", "${look.color}"), Text(${literal(goal)}, "sm"), Spacer(), Badge(${literal(stateLabel)}, "${look.color}")], 2, "center")`
    )
  })

  if (hidden > 0) {
    // The cap stays; the count is what keeps a card from reading as the whole list.
    lines.push(`more = Text(${literal(`+${hidden} more`)}, "xs", "muted")`)
  }

  return lines.join('\n')
}
