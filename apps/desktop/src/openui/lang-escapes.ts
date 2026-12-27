/**
 * Turn the escapes a program writes inside its string literals into the
 * characters they stand for.
 *
 * The reference app's programs write `"line one\nline two"` and expect a real
 * line break; our renderer passes the literal text through, so the reader sees
 * a backslash and an `n`. This is the smallest place to fix that: the program
 * text is normalised once, before it reaches the renderer, and only inside
 * double-quoted strings, so a backslash anywhere else in the program is left
 * alone.
 */

/** The characters a program's string literal may escape. */
const ESCAPES: Record<string, string> = {
  '"': '"',
  '\\': '\\',
  n: '\n',
  r: '\r',
  t: '\t'
}

export function unescapeLangStrings(program: string): string {
  let out = ''
  let inString = false

  for (let index = 0; index < program.length; index += 1) {
    const char = program[index]

    if (!inString) {
      if (char === '"') {
        inString = true
      }

      out += char
      continue
    }

    if (char === '\\') {
      const next = program[index + 1]
      const replacement = next === undefined ? undefined : ESCAPES[next]

      if (replacement !== undefined) {
        out += replacement
        index += 1
        continue
      }

      // An escape we do not know is kept as written, never dropped.
      out += char
      continue
    }

    if (char === '"') {
      inString = false
    }

    out += char
  }

  return out
}
