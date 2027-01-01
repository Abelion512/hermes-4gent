// @vitest-environment jsdom
/**
 * A row the program cannot describe keeps the native row.
 *
 * `toolCallLang` returns null when it has nothing to say about a row, and its
 * doc says the caller then draws the native row. This test holds that contract
 * from the caller's side: with no program, the native row is on screen instead
 * of a card that would have drawn only its title.
 */
import { cleanup, render } from '@testing-library/react'
import type { ComponentProps } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { setUiMode } from '@/store/ui-mode'

vi.mock('@/openui/tool-call-program', () => ({
  toolCallDetail: () => '',
  toolCallLang: () => null
}))

vi.mock('@assistant-ui/react', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  useAuiState: (select: (state: unknown) => unknown) =>
    select({ message: { id: 'msg-1', status: { type: 'complete' } }, thread: { isRunning: false } })
}))

const { ToolFallback } = await import('./fallback')

beforeEach(() => {
  setUiMode('visual')
})

afterEach(() => {
  cleanup()
  setUiMode('default')
})

describe('a settled tool row with no program', () => {
  it('draws the native row instead of a card with only its title', () => {
    const props = {
      args: { path: 'README.md' },
      result: { output: 'ok' },
      toolCallId: 'call-null-lang-1',
      toolName: 'read_file'
    } as unknown as ComponentProps<typeof ToolFallback>

    const { container } = render(<ToolFallback {...props} />)

    expect(container.querySelector('[data-conversation-scaffold]')).not.toBeNull()
  })
})
