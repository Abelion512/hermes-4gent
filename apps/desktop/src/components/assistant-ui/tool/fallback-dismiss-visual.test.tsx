// @vitest-environment jsdom
/**
 * A settled tool row the reader can close, in the mode that draws it as a card.
 *
 * In Visual mode a settled row with nothing to open is drawn as the library's own
 * card, and the card has nowhere to put the row's dismiss control, so the control
 * sits beside it. That placement is what this test holds: the control exists on
 * that path and pressing it takes the row off screen, the same way the native row
 * behaves.
 */
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $dismissedToolRows } from '@/store/tool-dismiss'
import { setUiMode } from '@/store/ui-mode'

vi.mock('@assistant-ui/react', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuiState: (select: (state: unknown) => unknown) =>
    select({ message: { id: 'msg-1', status: { type: 'complete' } }, thread: { isRunning: false } })
}))

const { ToolFallback } = await import('./fallback')

function renderSettledRow() {
  const props = {
    args: { path: 'README.md' },
    result: { output: 'ok' },
    toolCallId: 'call-dismiss-1',
    toolName: 'read_file'
  } as unknown as ComponentProps<typeof ToolFallback>

  return render(<ToolFallback {...props} />)
}

beforeEach(() => {
  setUiMode('visual')
})

afterEach(() => {
  cleanup()
  $dismissedToolRows.set({})
  setUiMode('default')
})

describe('dismissing a settled tool row drawn as a card', () => {
  it('offers the control and takes the row off screen when it is pressed', () => {
    const { container } = renderSettledRow()

    const row = container.querySelector('[data-slot="tool-block"]')

    expect(row).not.toBeNull()

    const dismiss = screen.getByRole('button', { name: 'Dismiss' })

    fireEvent.click(dismiss)

    expect(container.querySelector('[data-slot="tool-block"]')).toBeNull()
  })
})
