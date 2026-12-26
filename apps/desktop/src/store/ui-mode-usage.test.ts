import { describe, expect, it } from 'vitest'

import { addMessage, dayKey, emptyUsage, parseUsage, pruneUsage, usageSummary } from './ui-mode-usage'

const at = new Date(2026, 11, 27, 9, 0, 0)

describe('ui mode usage', () => {
  it('starts empty and survives a broken stored blob', () => {
    expect(parseUsage(null)).toEqual(emptyUsage())
    expect(parseUsage('{not json')).toEqual(emptyUsage())
    expect(parseUsage('{"messages":{"default":"x"}}').messages).toEqual({ default: 0, visual: 0 })
    expect(parseUsage('{"seen":["a",2,"b"]}').seen).toEqual(['a', 'b'])
  })

  it('counts a message in the mode it was drawn in, on the reader calendar day', () => {
    const usage = addMessage(addMessage(emptyUsage(), 'visual', at), 'default', at)

    expect(usage.messages).toEqual({ default: 1, visual: 1 })
    expect(usage.days).toEqual([{ day: dayKey(at), messages: { default: 1, visual: 1 } }])
    expect(usage.seen).toEqual([])
  })

  it('drops days older than the window and keeps the totals', () => {
    const old = new Date(2026, 11, 1, 9, 0, 0)
    const usage = pruneUsage(addMessage(emptyUsage(), 'visual', old), at)

    expect(usage.days).toEqual([])
    expect(usage.messages.visual).toBe(1)
  })

  it('separates the all-time total from the seven day window', () => {
    const old = new Date(2026, 11, 1, 9, 0, 0)
    const usage = addMessage(addMessage(emptyUsage(), 'visual', old), 'default', at)
    const summary = usageSummary(usage, at)

    expect(summary.total).toEqual({ default: 1, visual: 1 })
    expect(summary.window).toEqual({ default: 1, visual: 0 })
  })
})
