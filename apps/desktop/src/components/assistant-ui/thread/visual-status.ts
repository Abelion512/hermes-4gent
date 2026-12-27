/**
 * The line a Visual transcript shows while the turn has nothing to say yet.
 *
 * Status is text, so it is drawn as text: one `Caption`, no spinner of ours, no
 * card, no shimmer. The library's own theme decides how quiet it looks.
 *
 * The label comes from the caller because it is translated there; this file only
 * turns it into a program.
 */

/** The label as an OpenUI Lang program, or null when there is nothing to show. */
export function statusProgram(label: string): string | null {
  const text = label.trim()

  return text ? `root = Caption(${JSON.stringify(text)})` : null
}
