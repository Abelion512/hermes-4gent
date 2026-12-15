// @vitest-environment jsdom
import { AssistantRuntimeProvider, type ThreadMessage, useExternalStoreRuntime } from '@assistant-ui/react'
import { act, cleanup, fireEvent, render } from '@testing-library/react'
import { atom } from 'nanostores'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import type * as SessionsModule from '@/api/sessions'
import { type SessionView, SessionViewProvider } from '@/app/chat/session-view'
import { createdAt, stubThreadEnvironment } from '@/components/assistant-ui/test-utils'
import { __resetReasoningDisclosureMemoryForTests } from '@/components/assistant-ui/thread/reasoning-disclosure-memory'
import { toChatMessages } from '@/lib/chat-messages/hydration'
import { clearReasoningExpansions } from '@/store/reasoning-expansion'
import { $sessionTiles } from '@/store/session-states'
import type { SessionMessage, SessionMessageResponse } from '@/types/hermes'

import { Thread } from '.'

vi.mock('@/api/sessions', async importOriginal => ({
  ...(await importOriginal<typeof SessionsModule>()),
  getSessionMessage: vi.fn()
}))

const sessions = await import('@/api/sessions')
const getSessionMessage = vi.mocked(sessions.getSessionMessage)

const SESSION_ID = 'sess-reasoning'
const ROW_ID = 42

stubThreadEnvironment()

function view(sessionId: string): SessionView {
  return {
    $awaitingResponse: atom(false),
    $busy: atom(false),
    $cwd: atom(''),
    $fast: atom(false),
    $lastVisibleIsUser: atom(false),
    $messages: atom([]),
    $messagesEmpty: atom(false),
    $model: atom(''),
    $provider: atom(''),
    $reasoningEffort: atom(''),
    $reasoningEffortPending: atom(false),
    $reasoningEffortWire: atom(''),
    $runtimeId: atom(sessionId),
    $storedId: atom(sessionId),
    $transcriptStoredId: atom(sessionId),
    $turnStartedAt: atom(null),
    kind: 'primary'
  } as SessionView
}

function Harness({
  onDemand,
  text,
  content: contentOverride
}: {
  onDemand: boolean
  text?: string
  content?: ThreadMessage['content']
}) {
  // An on-demand row's parts come from the production hydration path, not from a hand-built part:
  // the server sends the row with its reasoning dropped and `display_metadata.has_reasoning` set,
  // and everything the block needs (the marker and the row it must fetch) has to survive
  // `toChatMessages`. A fixture that writes `sourceRowId` itself would pass while production,
  // which never stamped it on a reasoning part, could not fetch at all.
  const content = contentOverride ?? (onDemand
    ? toChatMessages([
        {
          role: 'assistant',
          content: 'The answer.',
          row_id: ROW_ID,
          display_metadata: { has_reasoning: true }
        } as SessionMessage
      ])[0].parts
    : [
        { type: 'reasoning', text: text ?? '' },
        { type: 'text', text: 'The answer.' }
      ])

  const message = {
    id: 'assistant-reasoning-1',
    role: 'assistant',
    // The runtime reads `metadata.unstable_state` off the newest assistant message, so every
    // assistant fixture carries it — the transcript's own messages always do.
    metadata: {},
    content,
    createdAt,
    status: { type: 'complete' }
  } as unknown as ThreadMessage

  const runtime = useExternalStoreRuntime<ThreadMessage>({
    isRunning: false,
    messages: [message],
    onNew: async () => {}
  })

  return (
    <SessionViewProvider value={view(SESSION_ID)}>
      <AssistantRuntimeProvider runtime={runtime}>
        <Thread />
      </AssistantRuntimeProvider>
    </SessionViewProvider>
  )
}

/** The Thinking block's header toggle. */
function thinkingToggle(container: HTMLElement): HTMLElement {
  const toggle = container.querySelector('[data-slot="disclosure-row-toggle"]')

  if (!toggle) {
    throw new Error('the Thinking block did not render a toggle')
  }

  return toggle as HTMLElement
}

const thinkingOpen = (container: HTMLElement) => thinkingToggle(container).getAttribute('aria-expanded') === 'true'

/** Open the Thinking disclosure the way a reader does: its header row. */
function openThinking(container: HTMLElement) {
  if (!thinkingOpen(container)) {
    fireEvent.click(thinkingToggle(container))
  }
}

const settle = () => act(async () => new Promise(resolve => setTimeout(resolve, 0)))

beforeEach(() => {
  getSessionMessage.mockReset()
  clearReasoningExpansions()
  // In the app the transcript on screen has an owner, and the on-demand fetch is scoped to it. A
  // harness with no owner would represent a state the app does not produce.
  $sessionTiles.set([
    {
      ownerRoute: { connectionId: 'conn-test', profile: 'work' },
      runtimeId: SESSION_ID,
      storedSessionId: SESSION_ID
    } as never
  ])
  // A block remembers whether the reader had it open, keyed by message id: without this a previous
  // test's open/closed state decides what the first click does here.
  __resetReasoningDisclosureMemoryForTests()
})

afterEach(() => {
  cleanup()
  clearReasoningExpansions()
  $sessionTiles.set([])
})

describe('Thinking block on demand', () => {
  it('renders the block for a row whose reasoning the page left out', () => {
    const { container } = render(<Harness onDemand />)

    expect(container.querySelector('[data-slot="aui_thinking-disclosure"]')).toBeTruthy()
    expect(getSessionMessage).not.toHaveBeenCalled()
  })

  it('fetches that one row when the reader opens the block, and shows the thought', async () => {
    getSessionMessage.mockResolvedValue({
      message: { content: 'answer', reasoning: 'The lock, then the retry budget.', role: 'assistant' },
      session_id: SESSION_ID
    })

    const { container } = render(<Harness onDemand />)
    openThinking(container)
    await settle()

    expect(getSessionMessage).toHaveBeenCalledTimes(1)
    expect(getSessionMessage.mock.calls[0]?.slice(0, 2)).toEqual([SESSION_ID, ROW_ID])
    expect(container.querySelector('[data-slot="aui_reasoning-text"]')?.textContent).toContain(
      'The lock, then the retry budget.'
    )
  })

  it('keeps the block when the fetch fails, and offers a retry', async () => {
    getSessionMessage.mockRejectedValueOnce(new Error('Request timed out after 30000ms'))

    const { container } = render(<Harness onDemand />)
    openThinking(container)
    await settle()

    expect(container.querySelector('[data-slot="aui_thinking-disclosure"]')).toBeTruthy()
    expect(container.querySelector('[data-slot="aui_reasoning-error"]')).toBeTruthy()

    getSessionMessage.mockResolvedValueOnce({
      message: { content: '', reasoning: 'Second try.', role: 'assistant' },
      session_id: SESSION_ID
    })
    fireEvent.click(container.querySelector('[data-slot="aui_reasoning-retry"]') as HTMLElement)
    await settle()

    expect(container.querySelector('[data-slot="aui_reasoning-text"]')?.textContent).toContain('Second try.')
  })

  it('fetches the row of the part flagged on demand, not the first reasoning part in the group', async () => {
    // A bubble that merges two rows can carry a reasoning part from each. The block's fetch has to
    // follow the part the page marked, or it reads another row's thought.
    getSessionMessage.mockResolvedValue({
      message: { content: 'answer', reasoning: 'The flagged row thought.', role: 'assistant' },
      session_id: SESSION_ID
    })

    const { container } = render(
      <Harness
        content={
          [
            { type: 'reasoning', text: 'A thought the page already carried.', sourceRowId: 900 },
            { type: 'reasoning', text: '', reasoningOnDemand: true, sourceRowId: ROW_ID },
            { type: 'text', text: 'The answer.' }
          ] as unknown as ThreadMessage['content']
        }
        onDemand
      />
    )
    openThinking(container)
    await settle()

    expect(getSessionMessage).toHaveBeenCalledWith(SESSION_ID, ROW_ID, {
      connectionId: 'conn-test',
      profile: 'work'
    })
  })

  it('shows why the fetch failed, so a timeout and a missing row do not read the same', async () => {
    getSessionMessage.mockRejectedValue(new Error('Request timed out after 30000ms'))

    const { container } = render(<Harness onDemand />)
    openThinking(container)
    await settle()

    expect(container.querySelector('[data-slot="aui_reasoning-error"]')).toBeTruthy()
    expect(container.textContent).toContain('Request timed out after 30000ms')
  })

  it('fetches when the block mounts already open, not only on a click', async () => {
    getSessionMessage.mockResolvedValue({
      message: { content: 'answer', reasoning: 'The remembered thought.', role: 'assistant' },
      session_id: SESSION_ID
    })

    const first = render(<Harness onDemand />)
    openThinking(first.container)
    await settle()
    expect(getSessionMessage).toHaveBeenCalledTimes(1)

    // The disclosure remembers that this block was open, keyed by the message and the block, so the
    // next mount renders it open with no click for the block to report.
    first.unmount()
    clearReasoningExpansions()

    const second = render(<Harness onDemand />)
    expect(thinkingOpen(second.container)).toBe(true)
    await settle()

    expect(getSessionMessage).toHaveBeenCalledTimes(2)
  })

  it('refuses to fetch when the transcript owner cannot be resolved', async () => {
    // No owner means no scope: the fetch would go to whichever gateway is active and share one cache
    // entry across owners, so the block fails closed instead of guessing.
    $sessionTiles.set([])

    const { container } = render(<Harness onDemand />)
    openThinking(container)
    await settle()

    expect(getSessionMessage).not.toHaveBeenCalled()
    expect(container.querySelector('[data-slot="aui_reasoning-error"]')).toBeTruthy()
  })

  it('never fetches for a row whose reasoning the page already carries', () => {
    const { container } = render(<Harness onDemand={false} text="Visible thought." />)

    expect(container.querySelector('[data-slot="aui_thinking-disclosure"]')).toBeTruthy()
    expect(getSessionMessage).not.toHaveBeenCalled()
  })

  it('makes one request when the block is opened, closed and opened again', async () => {
    let resolve: (value: SessionMessageResponse) => void = () => undefined
    getSessionMessage.mockReturnValue(new Promise<SessionMessageResponse>(resolveOnce => (resolve = resolveOnce)))

    const { container } = render(<Harness onDemand />)

    // Open, close, open again while the first request is still in flight.
    openThinking(container)
    fireEvent.click(thinkingToggle(container))
    fireEvent.click(thinkingToggle(container))

    expect(thinkingOpen(container)).toBe(true)
    expect(getSessionMessage).toHaveBeenCalledTimes(1)

    await act(async () => {
      resolve({ message: { content: '', reasoning: 'One thought.', role: 'assistant' }, session_id: SESSION_ID })
    })
    await settle()

    openThinking(container)
    await settle()

    expect(getSessionMessage).toHaveBeenCalledTimes(1)
    expect(container.querySelector('[data-slot="aui_reasoning-text"]')?.textContent).toContain('One thought.')
  })
})
