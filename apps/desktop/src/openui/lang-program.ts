/**
 * Reading a message as an OpenUI Lang program.
 *
 * Pure on purpose: nothing here imports a renderer, so the transcript can ask
 * "is this a program?" on every render without pulling the OpenUI packages in.
 *
 * The model writes a program as a list of statements, one per line
 * (`root = Col([...])`), and a data-heavy answer writes its rows as a multi-line
 * array literal:
 *
 *     places = [
 *       {name: "Kopi Toko Djawa", area: "Braga"},
 *       {name: "Armor Kopi", area: "Tahura"}
 *     ]
 *
 * The lines inside that array are not statements, and the library's parser
 * reads them as part of the statement above (`@openuidev/lang-core` `parse`
 * returns the whole program with no error). A line-by-line check that demands an
 * assignment on every line therefore calls a valid program "not a program", and
 * the transcript shows the reader the model's source instead of drawing it.
 * So the check follows the program's own bracket depth: a line at depth zero
 * must open a statement, and a line inside brackets continues the one above.
 */
import { unescapeLangStrings } from './lang-escapes'

/** Strip a fence the model wrapped the program in, if it wrapped one. */
/** The fence the model wrapped the program in, if it wrapped one. */
const CLOSED_FENCE = /```(?:openui|openui-lang|oui)?\s*\r?\n([\s\S]*?)```/i

/** An opening fence with no closing fence: the model was cut off mid-program. */
const OPEN_FENCE = /^```[^\n]*\r?\n([\s\S]*)$/

export function programText(text: string): string {
  if (!text) {
    return ''
  }

  const fenced = CLOSED_FENCE.exec(text)

  if (fenced?.[1] !== undefined) {
    return fenced[1].trim()
  }

  // A program cut off before its closing fence (the model hit its token limit, or
  // the stream was cancelled) still starts with the model's opening fence. Without
  // this the reader got the half-written program as raw source in a code block:
  // the strict check saw a message that was not only a fence, and the attempt check
  // saw a message that did not open with `root =`.
  const opened = OPEN_FENCE.exec(text.trim())

  return (opened?.[1] ?? text).trim()
}

/** Everything in the message that is not inside a fence, closed or not. */
function outsideFences(text: string): string {
  const closed = text.replace(/```[\s\S]*?```/g, '')
  const opened = /```[\s\S]*$/.exec(closed)

  return opened === null ? closed : closed.slice(0, opened.index)
}

/** The opening of a statement: `name = ` or `$name = `. */
const STATEMENT = /^(?:\$?[A-Za-z_][\w$]*\s*=)|^\/\//

/** The shape a program's entry point has: `root = Col(`, `root = Card(`. */
const ROOT_CALL = /^root\s*=\s*[A-Z][A-Za-z0-9]*\s*\(/m

/** The same, as the first line that is not blank or a comment. */
const ROOT_OPENS_THE_MESSAGE = /^(?:\/\/[^\n]*\n\s*)*root\s*=\s*[A-Z][A-Za-z0-9]*\s*\(/

/**
 * Whether the message is an attempt at a program: one that opens with
 * `root = SomeComponent(` and so was meant to be drawn, even if the rest of it
 * cannot be.
 *
 * The transcript uses this to keep a failed program's source out of the reader's
 * view: an attempt gets the failure notice. Prose stays prose, including prose
 * that quotes a program further down (the fenced example in an explanation of
 * OpenUI Lang), because it does not open with the program's entry point.
 */
export function programAttempt(text: string): boolean {
  if (!text) {
    return false
  }

  return ROOT_OPENS_THE_MESSAGE.test(text.trim())
}

/**
 * Whether every line of `body` is a statement, a comment, or a line that
 * continues the statement above it (brackets still open, or inside a string).
 */
function everyLineIsAStatement(body: string): boolean {
  let depth = 0
  let quote: '"' | "'" | null = null

  for (const rawLine of body.split('\n')) {
    const line = rawLine.trim()

    if (line === '') {
      continue
    }
    if (depth === 0 && quote === null && !STATEMENT.test(line)) {
      return false
    }

    for (let index = 0; index < rawLine.length; index += 1) {
      const char = rawLine[index]

      if (quote !== null) {
        if (char === '\\') {
          index += 1
        } else if (char === quote) {
          quote = null
        }
        continue
      }
      if (char === '/' && rawLine[index + 1] === '/') {
        // A comment runs to the end of its line, so a bracket inside it is prose.
        // Counting it left the scanner inside a statement it never entered, and the
        // prose lines after the comment then read as that statement's continuation.
        break
      }
      if (char === '"' || char === "'") {
        quote = char
        continue
      }
      if (char === '(' || char === '[' || char === '{') {
        depth += 1
      } else if (char === ')' || char === ']' || char === '}') {
        depth = Math.max(0, depth - 1)
      }
    }
    // A string that is still open at the end of a line belongs to a statement
    // that has not finished: the next line continues it, not starts a new one.
  }

  return true
}

/** Whether a message is a program rather than prose.
 *
 * A fenced program counts only when nothing but the fence is in the message.
 * An unfenced program counts when it starts a `root = Component(` statement and
 * every line either opens a statement, is a comment, or continues the statement
 * above it — which is what the model writes, including a multi-line data array.
 */
export function looksLikeProgram(text: string): boolean {
  if (!text) {
    return false
  }

  const body = programText(text)

  if (!ROOT_CALL.test(body)) {
    return false
  }

  if (/```/.test(text)) {
    return outsideFences(text).trim().length === 0
  }

  return everyLineIsAStatement(body)
}

/** Whether the transcript must treat this message as a program rather than prose.
 *
 * Both a program the library can draw and an attempt at one (it opens with the
 * entry point but does not pass the strict check) are the model's source, not
 * an answer: drawn as prose, the reader gets `root = Col([...])` and the rest of
 * the program's lines as markdown paragraphs. So the transcript asks this, not
 * `looksLikeProgram`, when it decides between the surface and the markdown
 * renderer. Prose that merely quotes a program further down still reads as
 * prose, because it does not open with the entry point.
 */
export function programInTranscript(text: string): boolean {
  return looksLikeProgram(text) || programAttempt(text)
}

/** Whether a message is still plausibly a program while it is arriving.
 *
 * `looksLikeProgram` needs the entry point, so a stream that opens with
 * `$cups = 2`, a comment, or a data array before `root = Col(` reads as prose for
 * as long as that prefix lasts: the reader sees the model's source and then a
 * card. This answers the weaker question the transcript asks while a turn runs —
 * every line so far opens a statement, is a comment, or continues the one above —
 * so the prefix waits behind the same mark the program itself waits behind.
 *
 * Deliberately not used to draw anything: only a settled message that passes
 * `looksLikeProgram` becomes a surface.
 */
export function programCandidate(text: string): boolean {
  if (text.includes('```')) {
    return false
  }

  const body = text.trim()

  if (body === '') {
    return false
  }

  return everyLineIsAStatement(body)
}

/** The program as the renderer reads it: its own string escapes resolved. */
export function renderableProgram(text: string): string {
  return badgeRowAsTextLine(unescapeLangStrings(programText(text), { keepQuoteEscapes: true }))
}
/**
 * A row of badges is one line of dim text, not a row of pills.
 *
 * The model likes to open an answer with `Row([Badge("1 komponen", null, "bot"),
 * Badge("1 paradigma", "purple", "sparkles")])`. On a phone that is a wall of
 * pills with icons, which reads as decoration and takes three lines. The labels
 * are the only part that carries meaning, so they are drawn as one muted line
 * separated by a middle dot, and no icon is asked for at all.
 *
 * One row per line: a `Row([...])` written across several lines is left as the library draws it.
 * A label that is not a string literal leaves the whole row alone, so no label is ever dropped.
 */
const BADGE_ROW = /^(\s*\$?[A-Za-z_][\w$]*\s*=\s*)Row\(\s*\[([\s\S]*?)\]\s*(?:,[^)]*)?\)\s*$/

export function badgeRowAsTextLine(program: string): string {
  return program
    .split('\n')
    .map(line => {
      const row = BADGE_ROW.exec(line)

      if (!row) {
        return line
      }

      const items = row[2]

      // Every item has to be a badge: a mixed row is a layout, not a set of labels.
      if (!/^(?:\s*Badge\([^)]*\)\s*,?\s*)+$/.test(items)) {
        return line
      }

      // Every label has to be a literal. A dynamic one (`Badge(@Count($n) + " komponen")`) cannot be
      // folded into a text line without evaluating it, and dropping just that badge would delete a
      // label the model asked for: the row stays as it is and the library draws it.
      // The first argument is read as a whole string literal when it is one, so a label that
      // contains a comma (`Badge("a, b", …)`) is not cut in half by the argument separator.
      const labels = [...items.matchAll(/Badge\(\s*("(?:[^"\\]|\\.)*"(?=\s*[,)])|[^,)]*)/g)].map(match =>
        /^"((?:[^"\\]|\\.)*)"$/.exec(match[1].trim())
      )
      const literals = labels.flatMap(label => (label ? [label[1]] : []))

      if (labels.length < 2 || literals.length !== labels.length) {
        return line
      }

      return `${row[1]}Text("${literals.join(' \u00b7 ')}", "sm", "muted")`
    })
    .join('\n')
}
