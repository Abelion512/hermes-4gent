/**
 * What Hermes is doing right now, in words a voice can use: the live engines get a quiet status
 * note ("Status (do not read out): the task is still running, …; latest: searching the web for …")
 * to answer "how's it going?" from, and a "finished" note once the task is over, and
 * chained Voice Chat speaks a short cached line per tool kind ("Still researching, looking through
 * sources now.") during a long tool run.
 */

/** The tool Hermes is running (the newest unfinished tool call of the turn). */
export interface VoiceToolActivity {
  name: string
  args?: Record<string, unknown>
}

/** How far the running turn has got: its current tool, finished tool steps, the todo plan's
 *  progress when it keeps one, and its newest interim words. */
export interface VoiceTurnProgress {
  tool: null | VoiceToolActivity
  stepsDone: number
  todo?: { current?: string; done: number; total: number }
  commentary?: string
}

/** The chained progress line a tool maps to (one cached clip per kind and locale). */
export type VoiceProgressKind = 'code' | 'default' | 'read' | 'search'

// First match wins: [tool-name pattern, chained kind, what the status note says Hermes is doing].
const TOOL_PROGRESS: ReadonlyArray<readonly [RegExp, VoiceProgressKind, string]> = [
  [/^(web_search|search_web|google_search)/, 'search', 'searching the web'],
  [/^(web_extract|web_fetch|fetch_url|fetch)/, 'read', 'reading a web page'],
  [/^browser/, 'read', 'browsing the web'],
  [/^(terminal|execute_code|process|shell|run_)/, 'code', 'running a command'],
  [/^(read_file|search_files)/, 'default', 'reading files'],
  [/^(write_file|patch)/, 'default', 'editing files'],
  [/^delegate_task/, 'default', 'working on several parts at once'],
  [/search/, 'search', 'searching']
]

const DETAIL_MAX_CHARS = 80

function progressRow(name: string): readonly [VoiceProgressKind, string] {
  const lower = name.toLowerCase()
  const row = TOOL_PROGRESS.find(([pattern]) => pattern.test(lower))

  return row ? [row[1], row[2]] : ['default', `using ${lower.replace(/[_-]+/g, ' ').trim()}`]
}

export function voiceProgressKind(toolName: null | string): VoiceProgressKind {
  return toolName ? progressRow(toolName)[0] : 'default'
}

/** A search query or the site being read: enough for "reading Hacker News now". */
function activityDetail(args: Record<string, unknown> | undefined): string {
  const query = [args?.query, args?.q, args?.search_term].find(value => typeof value === 'string' && value.trim())

  if (typeof query === 'string') {
    return ` for "${query.replace(/\s+/g, ' ').trim().slice(0, DETAIL_MAX_CHARS)}"`
  }

  const url = [args?.url, args?.urls].flat().find(value => typeof value === 'string')

  if (typeof url === 'string') {
    try {
      return ` on ${new URL(url).hostname.replace(/^www\./, '')}`
    } catch {
      return ''
    }
  }

  return ''
}

const COMMENTARY_MAX_CHARS = 200

// Steps are counted as "taken", never "finished": a voice read "finished 9 steps" as a part of the
// task being done and told the user so.
function stepsText({ stepsDone, todo }: VoiceTurnProgress): string {
  if (todo && todo.total > 0) {
    const current = todo.current ? ` (current step: "${todo.current.slice(0, DETAIL_MAX_CHARS)}")` : ''

    return `planned steps: ${todo.done} of ${todo.total} through${current}`
  }

  return stepsDone > 0 ? `${stepsDone} step${stepsDone === 1 ? '' : 's'} taken so far` : ''
}

// Notes are labelled records, never sentences the voice could say as they stand: GPT-Live read
// "Still working, nothing is finished yet." out word for word, even ahead of the result it said next.
const NOTE_LABEL = 'Status (do not read out):'

/** The quiet status note a live voice answers status questions from ("Status (do not read out):
 *  the task is still running, nothing is finished; latest: reading a web page on rei.com; planned
 *  steps: 3 of 5 through."), or null with nothing to report yet. */
export function voiceProgressNote(progress: VoiceTurnProgress): null | string {
  const steps = stepsText(progress)
  const doing = progress.tool
    ? `latest: ${progressRow(progress.tool.name)[1]}${activityDetail(progress.tool.args)}`
    : ''
  const commentary = progress.commentary?.replace(/\s+/g, ' ').trim().slice(-COMMENTARY_MAX_CHARS)

  if (!steps && !doing && !commentary) {
    return null
  }

  const words = commentary ? `working words, not a result: "${commentary}"` : ''
  const fields = [doing, steps, words].filter(Boolean).join('; ')

  return `${NOTE_LABEL} the task is still running, nothing is finished; ${fields}.`
}

/** The quiet note for a turn that failed: the work is not done, so the voice is never told the task
 *  is complete and never has a result to dress up. */
export function voiceFailedNote(): string {
  return (
    `${NOTE_LABEL} the task stopped before it was done: the work is not done and there is no result to say. ` +
    'If asked, say it did not go through and offer to run it again; never claim a result and never say the task is complete.'
  )
}

/** The quiet note for a turn that ended with nothing to show for it: no tool ran and there was no
 *  result to say. A finish claim needs one of the two, so the voice is nudged to say it is not done
 *  yet, in both languages the user speaks, so the line it says aloud fits either. */
export function voiceUnfinishedNote(): string {
  return (
    `${NOTE_LABEL} the task ended with no result to say and no tool having run: nothing was done yet. ` +
    'If asked, say it is not done yet and offer to run it again. ' +
    'Tugasnya belum dikerjakan dan belum ada hasil; kalau ditanya, bilang belum selesai dan tawarkan untuk dijalankan lagi.'
  )
}

const GIST_MAX_CHARS = 220

/** The quiet note a live voice gets once the task is over, so a later "how far along are you?" is
 *  answered "That's done: …" instead of from the last progress note. `result` is what was (or, with
 *  `said` false, is about to be) said: a status question can land as the result arrives. `failed`
 *  (the turn ended in Hermes' failed-turn boundary) gets the failure note instead: no result, and
 *  nothing the voice could say as "done". */
export function voiceFinishedNote(result: null | string, said = true, failed = false): string {
  if (failed) {
    return voiceFailedNote()
  }

  const clean = result?.replace(/\s+/g, ' ').trim() ?? ''

  if (!clean) {
    return `${NOTE_LABEL} the task is finished and left no result to repeat. If asked how it is going, say it is done and that there is nothing to add; never invent a result.`
  }

  const first = clean.split(/(?<=[.!?])\s+/)[0] ?? clean
  const gist = first.length > GIST_MAX_CHARS ? `${first.slice(0, GIST_MAX_CHARS).trimEnd()}…` : first
  const state = said
    ? 'the task is finished and its result was already said to the user'
    : 'the task is done and its result is about to be said to the user'

  return (
    `${NOTE_LABEL} ${state}: "${gist}" ` +
    'If asked how it is going, say it is done and repeat that briefly; it is not still in progress.'
  )
}
