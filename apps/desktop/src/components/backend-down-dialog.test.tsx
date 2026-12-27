import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { I18nProvider } from '@/i18n'
import { en } from '@/i18n/en'

import { BackendDownDialog } from './backend-down-dialog'

afterEach(cleanup)

function renderDialog(props: Partial<Parameters<typeof BackendDownDialog>[0]> = {}) {
  const onRestart = vi.fn()
  const onDismiss = vi.fn()

  render(
    <I18nProvider configClient={null} initialLocale="en">
      <BackendDownDialog open restarting={false} attempts={0} onRestart={onRestart} onDismiss={onDismiss} {...props} />
    </I18nProvider>
  )

  return { onRestart, onDismiss }
}

describe('backend down popup', () => {
  it('says the backend stopped and restarts it on request', () => {
    const { onRestart } = renderDialog()

    expect(screen.getByText(en.backendDown.title)).toBeTruthy()
    fireEvent.click(screen.getByText(en.backendDown.restart))
    expect(onRestart).toHaveBeenCalledTimes(1)
  })

  it('reads as restarting and takes no second restart while one is in flight', () => {
    const { onRestart } = renderDialog({ restarting: true })

    fireEvent.click(screen.getByText(en.backendDown.restarting))
    expect(onRestart).not.toHaveBeenCalled()
  })

  it('admits when the automatic restarts already failed', () => {
    renderDialog({ attempts: 2 })

    expect(screen.getByText(en.backendDown.autoFailed)).toBeTruthy()
  })
})
