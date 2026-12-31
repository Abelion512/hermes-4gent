import type { ThreadMessage } from '@assistant-ui/react'
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'

import { toChatMessages } from '@/lib/chat-messages'
import { toRuntimeMessage } from '@/lib/chat-runtime'
import { playSpeechText } from '@/lib/voice-playback'
import type { SessionMessage } from '@/types/hermes'

import { stubThreadEnvironment, ThreadRuntime } from '../test-utils'

import { Thread } from '.'

// The read-aloud row ends in a speech call; the row's own choice of text is what these tests
// assert, so the playback itself is replaced.
vi.mock('@/lib/voice-playback', async importOriginal => {
  const actual = await importOriginal<Record<string, unknown>>()

  return { ...actual, playSpeechText: vi.fn(async () => {}) }
})

beforeEach(stubThreadEnvironment)
afterEach(() => {
  cleanup()
  vi.unstubAllGlobals()
})

it('keeps background continuations in one response with one action bar and the original message identities', async () => {
  const content = '[IMPORTANT: Background process proc_example completed normally (exit code 0).\nOutput:\nVerified.]'
  const clipboard = { writeText: vi.fn().mockResolvedValue(undefined) }
  vi.stubGlobal('navigator', { ...navigator, clipboard })
  const branch = vi.fn()

  for (const display of [
    {},
    { display_kind: 'process_complete', display_metadata: { display_text: 'Background Process Finished: verify' } },
    { display_kind: 'async_delegation_complete', display_metadata: { display_text: 'Background agent finished' } }
  ]) {
    const stored = [
      { role: 'user', content: 'Verify it.', timestamp: 1 },
      { role: 'assistant', content: 'Checking the deployment.', timestamp: 2 },
      { role: 'user', content, timestamp: 3, ...display },
      { role: 'assistant', content: 'The deployment is verified.', timestamp: 4 }
    ] as SessionMessage[]

    const messages = toChatMessages(stored).map(toRuntimeMessage)

    const { container, rerender, unmount } = render(
      <ThreadRuntime messages={messages.slice(0, 2)}>
        <Thread onBranchInNewChat={branch} />
      </ThreadRuntime>
    )

    const original = container.querySelector('[data-role="assistant"]')

    rerender(
      <ThreadRuntime messages={messages}>
        <Thread onBranchInNewChat={branch} />
      </ThreadRuntime>
    )
    await waitFor(() => expect(container.textContent).toContain('The deployment is verified.'))
    expect(container.querySelectorAll('[data-slot="aui_turn-pair"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-slot="aui_response-group"]')).toHaveLength(1)
    expect(container.querySelectorAll('[data-slot="aui_msg-actions"]')).toHaveLength(1)
    expect(container.querySelector('[data-role="assistant"]')).toBe(original)
    expect(
      [...container.querySelectorAll('[data-role="assistant"]')].map(e => e.getAttribute('data-message-id'))
    ).toEqual([messages[1]!.id, messages[3]!.id])
    const actions = container.querySelector('[data-slot="aui_msg-actions"]') as HTMLElement
    // Default Copy reads only the tail reply; the full-response scope is a
    // separate explicit action (#118864). Each input-mode lane is covered in
    // response-copy-scope.test.tsx.
    fireEvent.click(within(actions).getAllByRole('button', { name: /^copy$/i })[0]!)
    await waitFor(() => expect(clipboard.writeText).toHaveBeenLastCalledWith('The deployment is verified.'))
    // Copy full response and Branch sit behind the turn's one actions menu. The trigger is hover-only
    // (outside the accessibility tree), so it is found by its label; the menu renders in a portal, so
    // its items are found through `screen`. The open is retried because a menu that is still closing
    // ignores the first Enter.
    const menuItem = async (name: RegExp) => {
      await waitFor(() => {
        if (screen.queryAllByRole('menuitem').length === 0) {
          fireEvent.keyDown(screen.getAllByLabelText('More actions')[0]!, { key: 'Enter' })
        }

        expect(screen.queryAllByRole('menuitem').length).toBeGreaterThan(0)
      })

      const item = screen.queryAllByRole('menuitem').find(candidate => name.test(candidate.textContent ?? ''))

      if (!item) {
        throw new Error(`no menu item matching ${String(name)}`)
      }

      return item
    }

    fireEvent.click(await menuItem(/copy full response/i))
    await waitFor(() =>
      expect(clipboard.writeText).toHaveBeenLastCalledWith('Checking the deployment.\n\nThe deployment is verified.')
    )
    fireEvent.click(await menuItem(/branch/i))
    expect(branch).toHaveBeenLastCalledWith(messages[3]!.id)

    const pending: ThreadMessage[] = [
      ...messages,
      { ...messages[3]!, role: 'assistant', id: 'next', content: [], status: { type: 'running' } } as ThreadMessage
    ]

    rerender(
      <ThreadRuntime messages={pending}>
        <Thread onBranchInNewChat={branch} />
      </ThreadRuntime>
    )
    await waitFor(() => expect(container.querySelectorAll('[data-role="assistant"]')).toHaveLength(3))
    expect(container.querySelectorAll('[data-slot="aui_msg-actions"]')).toHaveLength(1)

    unmount()

    const reloaded = render(
      <ThreadRuntime messages={messages}>
        <Thread />
      </ThreadRuntime>
    )

    expect(reloaded.container.querySelectorAll('[data-slot="aui_msg-actions"]')).toHaveLength(1)
    reloaded.unmount()
  }
})

it('ends the response at a real user prompt or unrelated system event', () => {
  const messages = toChatMessages([
    { role: 'user', content: 'First question', timestamp: 1 },
    { role: 'assistant', content: 'First answer', timestamp: 2 },
    { role: 'system', content: 'slash:/model\nmodel changed', timestamp: 3 },
    { role: 'assistant', content: 'Separate answer', timestamp: 4 },
    { role: 'user', content: 'Second question', timestamp: 5 },
    { role: 'assistant', content: 'Second answer', timestamp: 6 }
  ]).map(toRuntimeMessage)

  const { container } = render(
    <ThreadRuntime messages={messages}>
      <Thread />
    </ThreadRuntime>
  )

  expect(container.querySelectorAll('[data-slot="aui_turn-pair"]')).toHaveLength(2)
  expect(container.querySelectorAll('[data-slot="aui_msg-actions"]')).toHaveLength(3)
})

it('reuses cached group signatures for settled turns while a later reply streams', async () => {
  const settled = toChatMessages([
    { role: 'user', content: 'First question', timestamp: 1 },
    { role: 'assistant', content: 'First answer', timestamp: 2 },
    { role: 'user', content: 'Second question', timestamp: 3 }
  ]).map(toRuntimeMessage)
  const makeTail = (text: string): ThreadMessage =>
    ({
      ...toRuntimeMessage(toChatMessages([{ role: 'assistant', content: text, timestamp: 4 }])[0]!),
      id: 'streaming-tail',
      status: { type: 'running' }
    }) as ThreadMessage

  const { container, rerender } = render(
    <ThreadRuntime messages={[...settled, makeTail('tok0')]}>
      <Thread />
    </ThreadRuntime>
  )
  await waitFor(() => expect(container.textContent).toContain('tok0'))

  const stringifySpy = vi.spyOn(JSON, 'stringify')
  try {
    for (let i = 1; i <= 5; i += 1) {
      rerender(
        <ThreadRuntime messages={[...settled, makeTail(`tok0${' next'.repeat(i)}`)]}>
          <Thread />
        </ThreadRuntime>
      )
    }
    await waitFor(() => expect(container.textContent).toContain('next next next next next'))

    const settledId = settled[1]!.id
    const settledSerializations = stringifySpy.mock.calls.filter(
      ([value]) => Array.isArray(value) && value.some(item => item && typeof item === 'object' && 'id' in item && item.id === settledId)
    )
    expect(settledSerializations).toHaveLength(0)
  } finally {
    stringifySpy.mockRestore()
  }
})

it('reads the whole response only when Shift chose the read-aloud row', async () => {
  const speech = vi.mocked(playSpeechText)
  const stored = [
    { role: 'user', content: 'Verify it.', timestamp: 1 },
    { role: 'assistant', content: 'Checking the deployment.', timestamp: 2 },
    {
      role: 'user',
      content: '[IMPORTANT: Background process proc_example completed normally (exit code 0).\nOutput:\nVerified.]',
      timestamp: 3,
      display_kind: 'process_complete',
      display_metadata: { display_text: 'Background Process Finished: verify' }
    },
    { role: 'assistant', content: 'The deployment is verified.', timestamp: 4 }
  ] as SessionMessage[]

  render(
    <ThreadRuntime messages={toChatMessages(stored).map(toRuntimeMessage)}>
      <Thread />
    </ThreadRuntime>
  )

  // Radix dispatches its own select event, so the row has to read the shift from the key that
  // chose it. Without that, Shift+Enter on the row reads the tail reply instead of the response.
  const openReadAloud = async () => {
    await waitFor(() => {
      if (screen.queryAllByRole('menuitem').length === 0) {
        fireEvent.keyDown(screen.getAllByLabelText('More actions')[0]!, { key: 'Enter' })
      }

      expect(screen.queryAllByRole('menuitem').length).toBeGreaterThan(0)
    })

    const item = screen.queryAllByRole('menuitem').find(candidate => /read aloud/i.test(candidate.textContent ?? ''))

    if (!item) {
      throw new Error('no read-aloud row')
    }

    return item
  }

  fireEvent.keyDown(await openReadAloud(), { key: 'Enter' })
  await waitFor(() => expect(speech).toHaveBeenLastCalledWith('The deployment is verified.', expect.anything()))

  fireEvent.keyDown(await openReadAloud(), { key: 'Enter', shiftKey: true })
  await waitFor(() =>
    expect(speech).toHaveBeenLastCalledWith(
      'Checking the deployment.\n\nThe deployment is verified.',
      expect.anything()
    )
  )
})

it('forgets a Shift press that never chose the read-aloud row', async () => {
  const speech = vi.mocked(playSpeechText)
  const stored = [
    { role: 'user', content: 'Verify it.', timestamp: 1 },
    { role: 'assistant', content: 'Checking the deployment.', timestamp: 2 },
    {
      role: 'user',
      content: '[IMPORTANT: Background process proc_example completed normally (exit code 0).\nOutput:\nVerified.]',
      timestamp: 3,
      display_kind: 'process_complete',
      display_metadata: { display_text: 'Background Process Finished: verify' }
    },
    { role: 'assistant', content: 'The deployment is verified.', timestamp: 4 }
  ] as SessionMessage[]

  render(
    <ThreadRuntime messages={toChatMessages(stored).map(toRuntimeMessage)}>
      <Thread />
    </ThreadRuntime>
  )

  const openReadAloud = async () => {
    await waitFor(() => {
      if (screen.queryAllByRole('menuitem').length === 0) {
        fireEvent.keyDown(screen.getAllByLabelText('More actions')[0]!, { key: 'Enter' })
      }

      expect(screen.queryAllByRole('menuitem').length).toBeGreaterThan(0)
    })

    const item = screen.queryAllByRole('menuitem').find(candidate => /read aloud/i.test(candidate.textContent ?? ''))

    if (!item) {
      throw new Error('no read-aloud row')
    }

    return item
  }

  // Shift down on the row, then the pointer leaves it: nothing is selected, so the flag must
  // not survive the press. The next plain Enter reads the tail reply, not the whole group.
  const item = await openReadAloud()
  fireEvent.keyDown(item, { key: 'Shift', shiftKey: true })
  fireEvent.pointerLeave(item)
  fireEvent.keyDown(item, { key: 'Enter' })
  await waitFor(() => expect(speech).toHaveBeenLastCalledWith('The deployment is verified.', expect.anything()))
})
