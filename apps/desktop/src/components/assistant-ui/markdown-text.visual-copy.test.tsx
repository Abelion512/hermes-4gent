// A code fence in Visual mode carries its copy control in view: one glyph, named
// "Copy code", answering "Copied" after a copy. Default keeps the same glyph but
// only on hover, so the two modes stay honestly different rather than one of
// them silently restyling the other.
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $uiMode } from '@/store/ui-mode'

import { MarkdownTextContent } from './markdown-text'

const FENCE = '```ts\nconst paket = 3\nconsole.log(paket)\n```'
// What the fence holds, trailing newline included: a paste keeps the source's
// last line break, which is what the reader selected and what the block shows.
const CODE = 'const paket = 3\nconsole.log(paket)\n'

function stubClipboard() {
  const writeText = vi.fn().mockResolvedValue(undefined)

  vi.stubGlobal('navigator', { ...navigator, clipboard: { writeText } })

  return { writeText }
}

beforeEach(() => {
  $uiMode.set('default')
})

afterEach(() => {
  cleanup()
  $uiMode.set('default')
  vi.unstubAllGlobals()
})

describe('a code fence copy control', () => {
  it('keeps one glyph in view in Visual and copies the fence without the markdown', async () => {
    $uiMode.set('visual')
    const { writeText } = stubClipboard()

    render(<MarkdownTextContent disableArtifacts isRunning={false} text={FENCE} />)

    const button = await screen.findByRole('button', { name: 'Copy code' })

    // In view, but still a glyph: the words are the accessible name and the tooltip.
    expect(button.textContent).toBe('')
    expect(button.getAttribute('aria-label')).toBe('Copy code')

    fireEvent.click(button)

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(CODE))
    await waitFor(() => expect(button.getAttribute('aria-label')).toBe('Copied'))
  })

  it('stays a bare glyph in Default', async () => {
    const { writeText } = stubClipboard()

    render(<MarkdownTextContent disableArtifacts isRunning={false} text={FENCE} />)

    const button = await screen.findByRole('button', { name: 'Copy code' })

    // No visible words: the tooltip carries them, as before.
    expect(button.textContent).toBe('')

    fireEvent.click(button)

    await waitFor(() => expect(writeText).toHaveBeenCalledWith(CODE))
  })
})
