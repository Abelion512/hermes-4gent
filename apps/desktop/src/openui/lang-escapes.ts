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
  '/': '/',
  n: '\n',
  r: '\r',
  t: '\t'
}

/** The four hex digits a `\u` escape carries, and the two an `\x` escape carries. */
const HEX4 = /^[0-9a-fA-F]{4}$/
const HEX2 = /^[0-9a-fA-F]{2}$/

/** The character a `\u` or `\x` escape stands for, or null when it is not one. */
function hexEscape(program: string, index: number, digits: number): string | null {
  const hex = program.slice(index, index + digits)

  return (digits === 4 ? HEX4 : HEX2).test(hex) ? String.fromCharCode(parseInt(hex, 16)) : null
}

export function unescapeLangStrings(program: string, options: { keepQuoteEscapes?: boolean } = {}): string {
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

      // A quote escape has to survive when the text is going back to the parser: unescaping it
      // here handed the renderer `Badge("say "hi"")`, an invalid string whose content after the
      // quote was lost. Callers that only display the text keep the old behaviour.
      if ((next === '"' || next === '\\') && options.keepQuoteEscapes) {
        out += char + next
        index += 1
        continue
      }

      // A program is JSON-shaped, so it may spell a character it cannot type: `\u00e9` for `é`,
      // `\x41` for `A`. Left as written, the reader saw the escape instead of the character.
      // `\u` is read as one UTF-16 code unit at a time, so a surrogate pair written as two
      // escapes still comes out as the one character.
      if (next === 'u' || next === 'x') {
        const digits = next === 'u' ? 4 : 2
        const decoded = hexEscape(program, index + 2, digits)

        if (decoded !== null) {
          // The same rule as `\"` above: when the text goes back to the parser, an escape that
          // stands for a quote or a backslash has to stay an escape. Decoded, it ends the string it
          // sits in (`Text("a\u0022b")` became `Text("a"b")`, an invalid program) or escapes the
          // character after it (`\u005C` plus `n` became a newline the model never wrote).
          if (options.keepQuoteEscapes && (decoded === '"' || decoded === '\\')) {
            out += program.slice(index, index + digits + 2)
          } else {
            out += decoded
          }

          index += digits + 1
          continue
        }
      }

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
