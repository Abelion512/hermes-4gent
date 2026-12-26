import { act, render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { VisualTranscript } from './visual-thread'

describe('VisualTranscript', () => {
  it('leaves the rows exactly as they are when appearance is Native', () => {
    const { container } = render(
      <VisualTranscript active={false}>
        <p>plain row</p>
      </VisualTranscript>
    )

    expect(screen.getByText('plain row')).toBeTruthy()
    expect(container.querySelector('[data-visual-transcript]')).toBeNull()
  })

  it('marks the transcript and never hides the rows while the theme chunk loads', async () => {
    let view: ReturnType<typeof render> | null = null

    await act(async () => {
      view = render(
        <VisualTranscript active>
          <p>visual row</p>
        </VisualTranscript>
      )
    })

    expect(screen.getByText('visual row')).toBeTruthy()
    const marker = view!.container.querySelector('[data-visual-transcript]')
    expect(marker).not.toBeNull()
    expect(['loading', 'true']).toContain(marker!.getAttribute('data-visual-transcript'))
  })
})
