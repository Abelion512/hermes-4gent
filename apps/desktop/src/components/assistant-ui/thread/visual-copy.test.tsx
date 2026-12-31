// The Visual transcript's copy surface: one labelled control on the answer and
// one on every code fence, both saying "Copy" and then "Copied". What matters
// here is what reaches the clipboard and what the reader is told about it —
// a copy control that writes the wrong text, or that confirms without copying,
// is worse than no control at all.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toChatMessages } from '@/lib/chat-messages'
import { toRuntimeMessage } from '@/lib/chat-runtime'
import { $touchPointer } from '@/lib/touch-interaction'
import { $uiMode } from '@/store/ui-mode'
import type { SessionMessage } from '@/types/hermes'

import { stubThreadEnvironment, ThreadRuntime } from '../test-utils'

import { VISUAL_COPY_CLASS, VisualCopy } from './visual-copy'

import { Thread } from '.'

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined)

  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })

  return { writeText }
}

beforeEach(() => {
  stubThreadEnvironment()
  $uiMode.set('default')
})

afterEach(() => {
  cleanup()
  $touchPointer.set(false)
  $uiMode.set('default')
  vi.unstubAllGlobals()
  vi.useRealTimers()
})

describe('VisualCopy', () => {
  it('copies the words it was given and says so', async () => {
    const { writeText } = stubClipboard()

    render(<VisualCopy text="sudah dikirim, paketnya sampai sore" />)

    const button = screen.getByRole('button', { name: 'Copy' })

    expect(button.className).toContain(VISUAL_COPY_CLASS)
    expect(button.textContent).toContain('Copy')

    fireEvent.click(button)

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('sudah dikirim, paketnya sampai sore'))
    await waitFor(() => expect(button.textContent).toContain('Copied'))
    // The confirmation is also the accessible name, so a screen reader hears it.
    expect(button.getAttribute('aria-label')).toBe('Copied')
  })

  it('goes back to Copy once the confirmation has had its moment', async () => {
    vi.useFakeTimers()
    stubClipboard()

    render(<VisualCopy text="satu" />)

    const button = screen.getByRole('button', { name: 'Copy' })

    await act(async () => {
      fireEvent.click(button)
    })
    expect(button.textContent).toContain('Copied')

    act(() => {
      vi.advanceTimersByTime(1_600)
    })
    expect(button.textContent).toContain('Copy')
    expect(button.getAttribute('aria-label')).toBe('Copy')
  })

  it('reads the text at click time, so a streaming answer copies what is on screen', async () => {
    const { writeText } = stubClipboard()
    let current = 'pertama'

    render(<VisualCopy text={() => current} />)
    current = 'kedua'

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('kedua'))
  })

  // The footer's contract: what is copied is the message's own text, so a
  // program the transcript draws as a card still copies as the source the model
  // wrote. The payload is read at click time, which is also why a filled-in form
  // field cannot leak into it: a fill is view state, not message text.
  it('copies a drawn program as its source, not the card the reader sees', async () => {
    const { writeText } = stubClipboard()
    const program = 'root = Col([Title("Kopi Braga", "md"), TextField("nama", { label: "Nama" })])'

    render(<VisualCopy text={() => program} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(program))
  })

  it('does not claim a copy when the clipboard refused one', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })

    render(<VisualCopy text="tidak bisa" />)

    const button = screen.getByRole('button', { name: 'Copy' })

    fireEvent.click(button)

    await waitFor(() => expect(button.textContent).toContain('Failed'))
    expect(button.textContent).not.toContain('Copied')
  })
})

const stored: SessionMessage[] = [
  { role: 'user', content: 'Verify it.', timestamp: 1 },
  { role: 'assistant', content: 'The deployment is verified.', timestamp: 2 }
]

function renderThread() {
  const clipboard = stubClipboard()

  const rendered = render(
    <ThreadRuntime messages={toChatMessages(stored).map(toRuntimeMessage)}>
      <Thread />
    </ThreadRuntime>
  )

  return { clipboard, ...rendered }
}

describe('the answer copy in the Visual transcript', () => {
  it('is a labelled control that copies the answer and confirms it', async () => {
    $uiMode.set('visual')
    const { clipboard, container } = renderThread()

    await waitFor(() => expect(container.textContent).toContain('The deployment is verified.'))

    const copy = await waitFor(() => {
      const control = container.querySelector(`.${VISUAL_COPY_CLASS}`) as HTMLElement | null

      expect(control).not.toBeNull()

      return control as HTMLElement
    })

    expect(copy.textContent).toContain('Copy')

    fireEvent.click(copy)

    await waitFor(() => expect(clipboard.writeText).toHaveBeenLastCalledWith('The deployment is verified.'))
    await waitFor(() => expect(copy.textContent).toContain('Copied'))
  })

  it('stands the icon copy down in Visual, so one answer never offers two copies', async () => {
    $uiMode.set('visual')
    const { container } = renderThread()

    await waitFor(() => expect(container.textContent).toContain('The deployment is verified.'))

    const actions = container.querySelector('[data-slot="aui_msg-actions"]') as HTMLElement

    expect(within(actions).queryByRole('button', { name: /copy message/i })).toBeNull()
  })

  it('leaves Default exactly as it was: the icon copy, no labelled control', async () => {
    const { container } = renderThread()

    await waitFor(() => expect(container.textContent).toContain('The deployment is verified.'))

    const actions = container.querySelector('[data-slot="aui_msg-actions"]') as HTMLElement

    const icon = within(actions).getByRole('button', { name: /^copy$/i })

    // The Default copy is the bare glyph it always was; the words live in its
    // tooltip, not in the row.
    expect(icon.textContent).toBe('')
    expect(container.querySelector(`.${VISUAL_COPY_CLASS}`)).toBeNull()
  })
})
