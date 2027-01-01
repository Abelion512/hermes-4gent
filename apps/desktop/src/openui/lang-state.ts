/**
 * The state a program keeps, kept for as long as the page lives.
 *
 * A Visual answer is drawn from the model's program, and a program may hold a form:
 * a slider, a checkbox, a chosen tab. Those live inside the renderer, so scrolling a
 * message out of the virtualised transcript unmounts the card and the reader's choices
 * with it. The transcript hands the surface `initialState` when a message mounts and
 * `onStateUpdate` whenever the program changes its own state, so the two halves of that
 * contract meet here: a small map, one entry per message.
 *
 * The key is the session plus the program itself. A program is what a Visual answer IS,
 * so the same words in the same chat are the same message, and a re-render, a re-scroll
 * or a reload of the transcript finds the values the reader left behind.
 */
const states = new Map<string, Record<string, unknown>>()

/** The one entry a message's form state lives under. */
export function langStateKey(sessionId: null | string | undefined, lang: string): string {
  return `${sessionId ?? ''}::${lang}`
}

/** The values this message had when it last drew, or an empty record: a program that
 *  has never been touched starts from its own defaults. */
export function readLangState(key: string): Record<string, unknown> {
  return states.get(key) ?? {}
}

export function writeLangState(key: string, state: Record<string, unknown>): void {
  states.set(key, state)
}

/** Drop every entry. For tests, and for a page that leaves a chat for good. */
export function clearLangStates(): void {
  states.clear()
}
