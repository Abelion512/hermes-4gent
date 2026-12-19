// @vitest-environment jsdom
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

/**
 * The renderer is a chunk of its own, so it can fail to arrive (offline first
 * run, a build that dropped the chunk). The card's words are already in hand:
 * show them instead of an empty box.
 */
vi.mock('@openuidev/react-lang', () => Promise.reject(new Error('the renderer chunk did not arrive')))
vi.mock('@openuidev/react-ui/genui-lib', () => Promise.reject(new Error('the library chunk did not arrive')))

const { OpenUiSurface } = await import('./openui-surface')

describe('a renderer chunk that never arrives', () => {
  it('shows the card words instead of an empty box', async () => {
    const { container } = render(<OpenUiSurface fallback="Pilih: Satu · Dua" lang={'root = Card([cards])'} />)

    await waitFor(() => expect(container.textContent).toBe('Pilih: Satu · Dua'))
    expect(container.querySelector('[data-aero-openui="unavailable"]')).not.toBeNull()
  })
})
