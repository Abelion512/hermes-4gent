/**
 * What a delegated child's state says in the card and in the native list.
 *
 * The Visual card is fed by the same two functions the native task list reads:
 * `workTaskStatus` decides the badge, `delegateProgress` decides the one
 * progress line. They split on purpose for `interrupted` — the badge says
 * failed, the line counts it as cancelled — and that pair is what keeps a
 * stalled child from reading as work still in flight. A child that has not
 * started must never land in the running count either.
 */
import { describe, expect, it } from 'vitest'

import { delegateProgress, type DelegateRow } from './delegate-model'
import { workTaskStatus } from './work-task'

const row = (status: DelegateRow['status']): DelegateRow => ({
  activity: [],
  goal: `goal ${status}`,
  id: status,
  status
})

describe('a delegated child as both views report it', () => {
  it('gives every backend status the badge the native list uses', () => {
    expect(workTaskStatus('completed')).toBe('complete')
    expect(workTaskStatus('failed')).toBe('failed')
    expect(workTaskStatus('interrupted')).toBe('failed')
    expect(workTaskStatus('queued')).toBe('queued')
    expect(workTaskStatus('dispatched')).toBe('dispatched')
    expect(workTaskStatus('running')).toBe('checking')
  })

  it('counts a queued or dispatched child as waiting, never as running', () => {
    const progress = delegateProgress([row('queued'), row('dispatched'), row('running')])

    expect(progress).toEqual({ cancelled: 0, done: 0, running: 1, total: 3, waiting: 2 })
  })

  it('counts an interrupted child as cancelled once, and not as work in flight', () => {
    const progress = delegateProgress([row('interrupted'), row('completed'), row('failed')])

    expect(progress).toEqual({ cancelled: 1, done: 2, running: 0, total: 3, waiting: 0 })
  })
})
