// The Visual transcript's copy surface: one glyph control on the answer and one
// on every code fence, both named "Copy" and answering "Copied" for a moment
// after a copy. The words live in the tooltip and the accessible name, never as
// a permanent label; what matters here is what reaches the clipboard and what
// the reader is told about it — a copy control that writes the wrong text, or
// that confirms without copying, is worse than no control at all.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { toChatMessages } from '@/lib/chat-messages'
import { toRuntimeMessage } from '@/lib/chat-runtime'
import { $touchPointer } from '@/lib/touch-interaction'
import { $uiMode } from '@/store/ui-mode'
import type { SessionMessage } from '@/types/hermes'

import { stubThreadEnvironment, ThreadRuntime } from '../test-utils'

import { cardAnswerText, VISUAL_COPY_CLASS, VisualCopy } from './visual-copy'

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
    // A glyph, not a word: the label lives in the accessible name and the tooltip.
    expect(button.textContent).toBe('')

    fireEvent.click(button)

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('sudah dikirim, paketnya sampai sore'))
    await waitFor(() => expect(button.getAttribute('aria-label')).toBe('Copied'))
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
    expect(button.getAttribute('aria-label')).toBe('Copied')

    act(() => {
      vi.advanceTimersByTime(1_600)
    })
    expect(button.getAttribute('aria-label')).toBe('Copy')
    expect(button.textContent).toBe('')
  })

  it('reads the text at click time, so a streaming answer copies what is on screen', async () => {
    const { writeText } = stubClipboard()
    let current = 'pertama'

    render(<VisualCopy text={() => current} />)
    current = 'kedua'

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith('kedua'))
  })

  // The primitive copies exactly what it is handed, and reads it at click time so a
  // streaming answer copies what is on screen now. What the app hands it for a drawn
  // answer is the card's own words; `cardAnswerText` below owns that rule.
  it('copies the text it is handed, read at click time', async () => {
    const { writeText } = stubClipboard()
    const program = 'root = Col([Title("Kopi Braga", "md"), TextField("nama", { label: "Nama" })])'

    render(<VisualCopy text={() => program} />)

    fireEvent.click(screen.getByRole('button', { name: 'Copy' }))

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(program))
  })

  it("copies the card's visible words, not the program that drew it", () => {
    const host = globalThis.document.createElement('div')

    host.setAttribute('data-message-id', 'm-1')
    host.innerHTML =
      '<div data-openui="card"><h3>Kopi Braga</h3><p>Buka 07.00</p><button type="button">Kirim pilihan</button></div>'
    globalThis.document.body.append(host)

    expect(cardAnswerText('m-1', 'root = Col([Title("Kopi Braga")])')).toBe('Kopi Braga Buka 07.00')

    host.remove()
  })

  it('keeps two lines apart when the card writes them in separate elements', () => {
    const host = globalThis.document.createElement('div')

    host.setAttribute('data-message-id', 'm-2')
    // No whitespace between the elements: the card's lines are laid out, not typed.
    host.innerHTML =
      '<div data-openui="card"><div><span>Baris satu</span></div><div><span>Baris dua</span></div></div>'
    globalThis.document.body.append(host)

    expect(cardAnswerText('m-2', 'fallback')).toBe('Baris satu Baris dua')

    host.remove()
  })

  it('falls back to the message text when the message carries no card', () => {
    expect(cardAnswerText('no-such-message', 'dua baris')).toBe('dua baris')
  })

  it('does not claim a copy when the clipboard refused one', async () => {
    const writeText = vi.fn().mockRejectedValue(new Error('denied'))

    vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })

    render(<VisualCopy text="tidak bisa" />)

    const button = screen.getByRole('button', { name: 'Copy' })

    fireEvent.click(button)

    await waitFor(() => expect(button.getAttribute('aria-label')).toBe('Copy failed'))
    expect(button.getAttribute('aria-label')).not.toBe('Copied')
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
  it('is one glyph control that copies the answer and confirms it', async () => {
    $uiMode.set('visual')
    const { clipboard, container } = renderThread()

    await waitFor(() => expect(container.textContent).toContain('The deployment is verified.'))

    const copy = await waitFor(() => {
      const control = container.querySelector(`.${VISUAL_COPY_CLASS}`) as HTMLElement | null

      expect(control).not.toBeNull()

      return control as HTMLElement
    })

    expect(copy.getAttribute('aria-label')).toBe('Copy')
    expect(copy.textContent).toBe('')

    fireEvent.click(copy)

    await waitFor(() => expect(clipboard.writeText).toHaveBeenLastCalledWith('The deployment is verified.'))
    await waitFor(() => expect(copy.getAttribute('aria-label')).toBe('Copied'))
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
