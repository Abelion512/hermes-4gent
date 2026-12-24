// The turn on screen is what follows the chat's last user row. `findLastIndex` is -1 when a chat
// has no user row yet (a fresh chat, or a transcript that starts with the assistant's error), and
// `slice(-1 + 1)` then hands back EVERY row: an earlier turn's assistant error or retry notice was
// read as this turn's, so the live voice reported a failure that did not happen in it.
import { describe, expect, it } from 'vitest'

import type { ChatMessage } from '@/lib/chat-messages'

import { currentTurnMessages } from './use-composer-voice'

const row = (role: ChatMessage['role'], extra: Partial<ChatMessage> = {}) =>
  ({ id: `${role}-${Math.random()}`, parts: [], role, ...extra }) as ChatMessage

describe('currentTurnMessages', () => {
  it('reads nothing from a chat that has no user row', () => {
    const messages = [row('assistant', { error: 'loop_error' }), row('system', { failedTurnRetry: { prompt: 'resend the last prompt' } })]

    expect(currentTurnMessages(messages)).toEqual([])
  })

  it('keeps every row after a user row at the start of the chat', () => {
    const messages = [row('user'), row('assistant'), row('tool')]

    expect(currentTurnMessages(messages)).toHaveLength(2)
  })

  it('starts after the last user row, never an earlier turn', () => {
    const first = row('user')
    const oldError = row('assistant', { error: 'boom' })
    const last = row('user')
    const fresh = row('assistant')
    const messages = [first, oldError, last, fresh]

    expect(currentTurnMessages(messages)).toEqual([fresh])
  })
})
