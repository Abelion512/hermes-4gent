import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { SessionMessage } from '@/types/hermes'

const getSessionMessage = vi.fn()

vi.mock('@/api/sessions', () => ({ getSessionMessage: (...args: unknown[]) => getSessionMessage(...args) }))

const { $reasoningExpansion, clearReasoningExpansions, loadRowReasoning, reasoningExpansionKey, reasoningTextOf } =
  await import('./reasoning-expansion')

const row = (fields: Partial<SessionMessage>): { message: SessionMessage } =>
  ({ message: { content: 'answer', role: 'assistant', ...fields } as SessionMessage })

describe('reasoning on demand', () => {
  beforeEach(() => {
    getSessionMessage.mockReset()
    clearReasoningExpansions()
  })

  afterEach(() => {
    clearReasoningExpansions()
  })

  it('fetches one row once and serves the next open from the cache', async () => {
    getSessionMessage.mockResolvedValue(row({ reasoning: 'The lock, then the retry.' }))

    const first = await loadRowReasoning('sess', 7)
    const second = await loadRowReasoning('sess', 7)

    expect(first).toBe('The lock, then the retry.')
    expect(second).toBe('The lock, then the retry.')
    expect(getSessionMessage).toHaveBeenCalledTimes(1)
    expect(getSessionMessage).toHaveBeenCalledWith('sess', 7, undefined)
    expect($reasoningExpansion(reasoningExpansionKey('sess', 7))?.get()).toEqual({
      status: 'loaded',
      text: 'The lock, then the retry.'
    })
  })

  it('shares one request between opens that overlap', async () => {
    let resolve: (value: unknown) => void = () => undefined
    getSessionMessage.mockReturnValue(new Promise(resolveOnce => (resolve = resolveOnce)))

    const first = loadRowReasoning('sess', 9)
    const second = loadRowReasoning('sess', 9)

    expect(getSessionMessage).toHaveBeenCalledTimes(1)
    expect($reasoningExpansion(reasoningExpansionKey('sess', 9))?.get()).toEqual({ status: 'loading' })

    resolve(row({ reasoning: 'One thought.' }))
    await expect(Promise.all([first, second])).resolves.toEqual(['One thought.', 'One thought.'])
    expect(getSessionMessage).toHaveBeenCalledTimes(1)
  })

  it('does not cache a row that carries no readable reasoning as loaded', async () => {
    // A row whose envelope this client cannot read, or whose stored thought changed after the marker
    // was written, used to cache `loaded` with empty text: the block then rendered nothing, for good,
    // with no Retry. It has to stay retryable.
    getSessionMessage.mockResolvedValueOnce(row({})).mockResolvedValueOnce(row({ reasoning: 'Second try.' }))

    const first = await loadRowReasoning('sess', 11)

    expect(first).toBe('')
    expect($reasoningExpansion(reasoningExpansionKey('sess', 11))?.get()).toMatchObject({ status: 'error' })

    const second = await loadRowReasoning('sess', 11)

    expect(second).toBe('Second try.')
    expect(getSessionMessage).toHaveBeenCalledTimes(2)
  })

  it('records a failure, keeps it visible, and retries on the next open', async () => {
    getSessionMessage.mockRejectedValueOnce(new Error('Request timed out after 30000ms')).mockResolvedValueOnce(
      row({ reasoning: 'Second try.' })
    )

    await expect(loadRowReasoning('sess', 11)).rejects.toThrow('timed out')
    expect($reasoningExpansion(reasoningExpansionKey('sess', 11))?.get()).toEqual({
      status: 'error',
      error: 'Request timed out after 30000ms'
    })

    await expect(loadRowReasoning('sess', 11)).resolves.toBe('Second try.')
    expect(getSessionMessage).toHaveBeenCalledTimes(2)
  })

  it('reads the same canonical fields the transcript does', () => {
    expect(reasoningTextOf({ content: '', role: 'assistant', display_reasoning: 'Display copy.' } as SessionMessage)).toBe(
      'Display copy.'
    )
    expect(reasoningTextOf({ content: '', role: 'assistant', reasoning: 'Plain.' } as SessionMessage)).toBe('Plain.')
    expect(
      reasoningTextOf({ content: '', reasoning_content: 'Provider field.', role: 'assistant' } as SessionMessage)
    ).toBe('Provider field.')
    expect(
      reasoningTextOf({
        content: '',
        reasoning_details: JSON.stringify([{ type: 'thinking', thinking: 'From the envelope.' }]),
        role: 'assistant'
      } as SessionMessage)
    ).toBe('From the envelope.')
    expect(reasoningTextOf({ content: 'answer', role: 'assistant' } as SessionMessage)).toBe('')
  })

  it('forgets cached rows when the gateway switches', async () => {
    getSessionMessage.mockResolvedValue(row({ reasoning: 'Cached.' }))

    await loadRowReasoning('sess', 13)
    clearReasoningExpansions()

    expect($reasoningExpansion(reasoningExpansionKey('sess', 13))?.get()).toBeUndefined()
    await loadRowReasoning('sess', 13)
    expect(getSessionMessage).toHaveBeenCalledTimes(2)
  })
})
