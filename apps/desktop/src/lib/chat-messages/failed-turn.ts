import type { ChatMessage } from './types'

/** Did the turn that just settled close as a failed turn? Hermes' boundary row for it hydrates as a
 *  system notice carrying `displayKind: 'failed_turn'`, so "no speakable reply" must never be read
 *  as a finished turn: a failed turn has no result to say, and the voice would report work it never
 *  did (live take, 19 Dec 2026). */
export function lastTurnFailed(messages: ChatMessage[]): boolean {
  const lastUser = messages.findLastIndex(message => message.role === 'user')

  return messages.slice(lastUser + 1).some(message => message.displayKind === 'failed_turn')
}
