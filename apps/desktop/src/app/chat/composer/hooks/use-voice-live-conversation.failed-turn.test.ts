// @vitest-environment jsdom
// The turn's own boundary decides what the voice is told once it settles. A failed turn (Hermes'
// failed_turn row) has no result: the voice must hear that it stopped, never that it is done, or it
// reports work that never ran as finished. A turn with neither a result nor a tool step gets the
// same honest nudge.
import { act, cleanup, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type { LiveTranscriptFragment, VoiceLiveHandlers } from '@/lib/voice-live'
import { voiceFailedNote, voiceFinishedNote, voiceUnfinishedNote } from '@/lib/voice-progress'

import { useVoiceLiveConversation } from './use-voice-live-conversation'

const transport = vi.hoisted(() => ({
  handlers: [] as VoiceLiveHandlers[],
  sessions: [] as { think: ReturnType<typeof vi.fn> }[]
}))

vi.mock('@/lib/voice-live', async importOriginal => {
  const actual = (await importOriginal()) as Record<string, unknown>

  return {
    ...actual,
    VoiceLiveSession: class {
      close = vi.fn()
      connected = true
      instruct = vi.fn()
      progress = vi.fn()
      setMuted = vi.fn()
      speak = vi.fn()
      think = vi.fn()
      wrapUp = vi.fn()
      contextWindow = () => []
      constructor(handlers: VoiceLiveHandlers) {
        transport.handlers.push(handlers)
        transport.sessions.push(this)
      }

      async start(): Promise<void> {}
    }
  }
})

const REQUEST: LiveTranscriptFragment[] = [
  { endMs: 1, speaker: 'user', startMs: 0, text: 'Set up three new voices for me.' }
]
// Long enough for the submit grace (15 s), the idle hold (1.5 s), the finished note's own hold
// (2 s) and one poll of it.
const SETTLED_MS = 20_000

beforeEach(() => {
  transport.handlers.length = 0
  transport.sessions.length = 0
  vi.useFakeTimers()
})

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

async function liveCall(options: { steps?: number; turnFailed: () => boolean }) {
  const hook = renderHook(() =>
    useVoiceLiveConversation({
      busy: false,
      consumePendingResponse: vi.fn(),
      enabled: true,
      onSubmit: vi.fn(),
      pendingResponse: () => null,
      seedHistory: () => [],
      turnFailed: options.turnFailed,
      turnProgress: () => ({ stepsDone: options.steps ?? 0, tool: null })
    })
  )

  await act(async () => {
    await hook.result.current.start()
  })

  const wait = (ms: number) =>
    act(async () => {
      await vi.advanceTimersByTimeAsync(ms)
    })

  // The hook's onDelegation is async (it judges the request first): let its microtasks run before
  // the clock moves, or the delegation never exists and no note can settle.
  const delegate = (id: string) =>
    act(async () => {
      void transport.handlers.at(-1)!.onDelegation(id, REQUEST, { action: 'ask', request: REQUEST[0].text })
      await Promise.resolve()
      await Promise.resolve()
    })

  return { delegate, handlers: transport.handlers.at(-1)!, session: transport.sessions.at(-1)!, wait }
}

const notesSent = (session: { think: ReturnType<typeof vi.fn> }) => session.think.mock.calls.map(call => call[1])

describe('the note a settled live turn leaves the voice', () => {
  it('a failed turn gets the failure note, and nothing that reads as done', async () => {
    const { delegate, session, wait } = await liveCall({ steps: 2, turnFailed: () => true })

    await delegate('d1')
    await wait(SETTLED_MS)

    expect(notesSent(session)).toContain(voiceFailedNote())
    expect(notesSent(session).join(' ')).not.toMatch(/the task is finished/)
  })

  it('a turn with no tool step and no result is nudged that nothing was done', async () => {
    const { delegate, session, wait } = await liveCall({ steps: 0, turnFailed: () => false })

    await delegate('d1')
    await wait(SETTLED_MS)

    expect(notesSent(session)).toContain(voiceUnfinishedNote())
    expect(notesSent(session).join(' ')).not.toMatch(/the task is finished/)
  })

  it('a turn that did run a tool keeps the finished note, with nothing to invent', async () => {
    const { delegate, session, wait } = await liveCall({ steps: 1, turnFailed: () => false })

    await delegate('d1')
    await wait(SETTLED_MS)

    expect(notesSent(session)).toContain(voiceFinishedNote(null))
    expect(notesSent(session).join(' ')).not.toContain(voiceFailedNote())
  })
})
