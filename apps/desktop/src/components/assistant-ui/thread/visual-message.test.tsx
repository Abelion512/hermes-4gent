import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { VisualMessage } from './visual-message'

describe('VisualMessage', () => {
  it('draws the message with the library, not with a fallback', async () => {
    const { container } = render(
      <VisualMessage fallback={<span>fallback text</span>} role="assistant" sessionId={null} text="Sudah dikirim." />
    )

    // The surface draws a loading placeholder until the library chunk arrives, so wait for the
    // drawing itself; a bare [data-openui] matches that placeholder and raced the assertion below.
    await waitFor(() => {
      expect(container.querySelector('[data-openui]:not([data-openui="loading"])')).not.toBeNull()
    })
    expect(await screen.findByText('Sudah dikirim.')).toBeTruthy()
    // The library drew it: its own markdown block, not our fallback.
    await waitFor(() => {
      expect(container.querySelector('.openui-intelligent-markdown')).not.toBeNull()
    })
    expect(screen.queryByText('fallback text')).toBeNull()
  })

  it('draws a question on the library card, not as an answer', async () => {
    const { container } = render(
      <VisualMessage fallback={<span>fallback text</span>} role="user" sessionId={null} text="kirim 3 paket" />
    )

    await waitFor(() => {
      expect(container.querySelector('[data-openui-kind="message-user"]')).not.toBeNull()
    })
    expect(await screen.findByText('kirim 3 paket')).toBeTruthy()
  })

  it('falls back to the default drawing when there is nothing to draw', () => {
    const { container } = render(
      <VisualMessage fallback={<span>empty message</span>} role="user" sessionId={null} text={'   '} />
    )

    expect(screen.getByText('empty message')).toBeTruthy()
    expect(container.querySelector('[data-openui]')).toBeNull()
  })
})