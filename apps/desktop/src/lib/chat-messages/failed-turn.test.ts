import { describe, expect, it } from 'vitest'

import { lastTurnFailed } from './failed-turn'
import type { ChatMessage } from './types'

let seq = 0
const row = (role: ChatMessage['role'], extra: Partial<ChatMessage> = {}): ChatMessage => ({
  id: `${role}-${seq++}`,
  parts: [],
  role,
  ...extra
})

describe('lastTurnFailed', () => {
  it('sees the failed turn Hermes closed after the user prompt', () => {
    const messages = [
      row('user'),
      row('assistant', { displayKind: 'failed_turn' })
    ]

    expect(lastTurnFailed(messages)).toBe(true)
  })

  it('ignores a failure from an earlier turn', () => {
    const messages = [
      row('user'),
      row('assistant', { displayKind: 'failed_turn' }),
      row('user'),
      row('assistant')
    ]

    expect(lastTurnFailed(messages)).toBe(false)
  })

  it('is false for a turn that ended without any notice', () => {
    expect(lastTurnFailed([row('user'), row('assistant')])).toBe(false)
  })
})
