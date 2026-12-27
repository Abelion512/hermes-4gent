// @vitest-environment jsdom
/**
 * The Visual surface when its chunk never arrives: the reader gets the answer as
 * words, and the DOM says which failure it was. Nothing else in the suite loads
 * a renderer that rejects.
 */
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { OpenUiLangSurface } from './lang-surface'

vi.mock('@openuidev/react-lang', () => {
  throw new Error('chunk failed to load')
})

vi.mock('@openuidev/react-components', () => ({ ThemeProvider: () => null }))
vi.mock('@openuidev/intelligent-ui-library', () => ({ library: { extend: () => ({}) } }))

afterEach(cleanup)

describe('OpenUiLangSurface / the renderer never loads', () => {
  it('[F6] the answer is drawn as its own words and the DOM names the failure', async () => {
    const { container } = render(
      <OpenUiLangSurface fallback={<pre data-fallback="">root = Title("Mau kopi apa?", "lg")</pre>} lang={'root = Title("x", "lg")'} />
    )

    await waitFor(() => expect(container.querySelector('[data-openui-lang="failed"]')).not.toBeNull())
    expect(container.textContent).toContain('root = Title')
    // A failure is a reading, not a blank slot: the surface keeps the words.
    expect(container.querySelector('[data-fallback]')).not.toBeNull()
  })
})
