/**
 * The words a program's hand-off carries: its own parameter, else the library's summary.
 *
 * Its own module so the surface that draws a program can read the message without
 * importing the chat surface — and the gallery it loads — into every importer.
 */
export function messageOf(event: { humanFriendlyMessage?: string; params?: Record<string, unknown> }): string {
  const message = event.params?.message

  return typeof message === 'string' && message.trim() ? message : (event.humanFriendlyMessage ?? '')
}
