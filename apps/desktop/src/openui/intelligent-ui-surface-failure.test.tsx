// @vitest-environment jsdom
import { render, waitFor } from '@testing-library/react'
import { describe, expect, it, vi } from 'vitest'

/**
 * The renderer is a chunk of its own, so it can fail to arrive (offline first
 * run, a build that dropped the chunk). The unified surface still has the
 * card's words in hand and must show them instead of an empty box.
 */
vi.mock('@openuidev/react-lang', () => Promise.reject(new Error('the renderer chunk did not arrive')))
vi.mock('@openuidev/intelligent-ui-library', () => Promise.reject(new Error('the library chunk did not arrive')))

const { IntelligentUiSurface } = await import('./intelligent-ui-surface')

describe('an Intelligent UI renderer chunk that never arrives', () => {
  it('shows the card words instead of an empty box', async () => {
    const { container } = render(<IntelligentUiSurface fallback="Pilih: Satu · Dua" lang={'root = Card([opts])'} />)

    await waitFor(() => expect(container.textContent).toBe('Pilih: Satu · Dua'))
    expect(container.querySelector('[data-intelligent-ui="unavailable"]')).not.toBeNull()
  })
})
