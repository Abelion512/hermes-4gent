/**
 * The Visual transcript with nothing in it yet.
 *
 * An empty chat is a heading and one quiet line, drawn by the library: no
 * illustration, no card, no grid of suggestions of our own. The words are the
 * caller's (they are translated there); this file only turns them into a
 * program.
 */

/** Escape a program string literal. */
const quote = (text: string): string => JSON.stringify(text)

/** The empty transcript, or null when the caller has no words to show. */
export function emptyProgram(title: string, hint: string): string | null {
  const heading = title.trim()
  const line = hint.trim()

  if (!heading && !line) {
    return null
  }

  const parts = [heading ? `title = Title(${quote(heading)}, "lg")` : '', line ? `hint = Caption(${quote(line)})` : '']
    .filter(Boolean)
    .join('\n')
  const children = [heading ? 'title' : '', line ? 'hint' : ''].filter(Boolean).join(', ')

  return `${parts}\nroot = Col([${children}], 2)`
}
