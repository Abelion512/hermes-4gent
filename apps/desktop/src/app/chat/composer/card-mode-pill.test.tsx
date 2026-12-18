import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { I18nProvider } from '@/i18n'
import { $cardMode } from '@/store/card-mode'

import { CardModePill } from './card-mode-pill'

const renderPill = () =>
  render(
    <I18nProvider configClient={null} initialLocale="en">
      <CardModePill disabled={false} />
    </I18nProvider>
  )

describe('composer card-mode pill', () => {
  beforeEach(() => {
    window.localStorage.clear()
    $cardMode.set('openui')
  })

  afterEach(cleanup)

  it('shows the mode the chat draws with', () => {
    renderPill()

    expect(screen.getByTestId('card-mode-pill').textContent).toContain('OpenUI')
  })

  it('switches the transcript to plain answers and remembers it', async () => {
    renderPill()

    fireEvent.pointerDown(screen.getByTestId('card-mode-pill'), { button: 0, ctrlKey: false, pointerType: 'mouse' })
    fireEvent.click(screen.getByTestId('card-mode-pill'))

    await waitFor(() => expect(screen.getByTestId('card-mode-default')).toBeTruthy())
    fireEvent.click(screen.getByTestId('card-mode-default'))

    await waitFor(() => expect($cardMode.get()).toBe('default'))
    expect(window.localStorage.getItem('hermes.desktop.cardMode.v1')).toBe('default')
    await waitFor(() => expect(screen.getByTestId('card-mode-pill').textContent).toContain('Default'))
  })
})
