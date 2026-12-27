/**
 * A transcript message as an OpenUI Lang program.
 *
 * Visual mode draws the transcript with the Intelligent UI library, and the
 * library draws programs, not React trees. This file is the bridge: one message
 * in, one small program out.
 *
 * The rules are deliberately boring, because a transcript is not a design
 * surface:
 *
 *  - An answer is prose, so it is one `Markdown` node: the library's own
 *    markdown, not a second renderer of ours.
 *  - A question is the reader's own words, so it sits in a `Card` with the soft
 *    variant: a surface that separates it from the answer without becoming a
 *    bubble of ours.
 *  - Nothing else is added. No title, no badge, no wrapper, no button.
 *
 * A message the library cannot draw must still be readable: the caller keeps the
 * source text as the fallback, so a rejected program degrades to prose.
 */

export type VisualMessageRole = 'assistant' | 'user'

/** The library's string literal: backslash, then the quote, then newlines. */
export function langString(text: string): string {
  const escaped = text
    .replace(/\\/g, '\\\\')
    .replace(/"/g, '\\"')
    .replace(/\r\n?/g, '\n')
    .replace(/\n/g, '\\n')

  return `"${escaped}"`
}

/** An answer: the library's markdown, alone. */
export function assistantProgram(text: string): string {
  return `root = Markdown(${langString(text)})`
}

/** A question: the reader's words on a soft surface. */
export function userProgram(text: string): string {
  return `root = Card([Markdown(${langString(text)})], "soft")`
}

export function programForMessage(role: VisualMessageRole, text: string): string {
  return role === 'user' ? userProgram(text) : assistantProgram(text)
}

/** Text with nothing but whitespace is not a message the library should draw. */
export function hasDrawableText(text: string): boolean {
  return text.trim().length > 0
}

/**
 * Whether this text is plain prose, with nothing the default renderer must keep
 * doing. Directives (`::ui`), images, code fences and inline HTML still need the
 * Hermes renderer until they are ported, so Visual leaves them alone.
 */
export function isPlainProse(text: string): boolean {
  return !/(::|!\[|```|<[a-zA-Z/])/.test(text)
}

/**
 * Whether this text should be drawn by the library right now.
 *
 * A streaming answer is not drawn by the library: the program is rebuilt from
 * the whole text on every token, and re-parsing half a markdown document on
 * each chunk is how a transcript jitters and flashes. The Hermes renderer draws
 * the growing text; the library draws it once the turn settles.
 */
export function shouldDrawWithLibrary(input: { mode: 'default' | 'visual'; running: boolean; text: string }): boolean {
  return input.mode === 'visual' && !input.running && isPlainProse(input.text) && hasDrawableText(input.text)
}
