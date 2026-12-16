import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { $browserShortViewport, $virtualKeyboardOpen } from '@/lib/browser-viewport'
import { setInterfaceMode } from '@/store/interface-mode'
import { $shellChoice } from '@/store/shell-variant'

import { useStatusBarHostsReadouts } from './status-bar-presence'

function Probe() {
  return <span data-testid="hosted">{String(useStatusBarHostsReadouts())}</span>
}

const hosted = () => screen.getByTestId('hosted').textContent

/** jsdom's matchMedia always says no; the hook asks it whether the bar is on screen and wide enough,
 *  so each case answers for the width it is about. */
function stubWidth({ wide = true }: { wide?: boolean } = {}) {
  window.matchMedia = vi.fn().mockImplementation((query: string) => ({
    addEventListener: () => {},
    matches: query.includes('min-width') ? wide : false,
    media: query,
    removeEventListener: () => {}
  })) as unknown as typeof window.matchMedia
}

beforeEach(() => {
  stubWidth()
  $shellChoice.set(true)
  setInterfaceMode('advanced')
  $browserShortViewport.set(false)
  $virtualKeyboardOpen.set(false)
})

afterEach(() => {
  cleanup()
  setInterfaceMode('simple')
  $shellChoice.set(null)
  $browserShortViewport.set(false)
  $virtualKeyboardOpen.set(false)
})

describe('who carries the machine readouts', () => {
  it('gives them to the bar on the redesign shell with developer chrome', () => {
    render(<Probe />)

    expect(hosted()).toBe('true')
  })

  it('leaves them to the chat column on the classic shell', () => {
    act(() => $shellChoice.set(false))

    render(<Probe />)

    expect(hosted()).toBe('false')
  })

  it('leaves them to the chat column in Simple mode, where there is no bar', () => {
    act(() => setInterfaceMode('simple'))

    render(<Probe />)

    expect(hosted()).toBe('false')
  })

  it('leaves them to the chat column when the bar is on screen but too narrow to hold them', () => {
    stubWidth({ wide: false })

    render(<Probe />)

    expect(hosted()).toBe('false')
  })

  it('leaves them to the chat column when a short viewport or a raised keyboard takes the bar away', () => {
    render(<Probe />)
    expect(hosted()).toBe('true')

    act(() => $browserShortViewport.set(true))
    expect(hosted()).toBe('false')

    act(() => {
      $browserShortViewport.set(false)
      $virtualKeyboardOpen.set(true)
    })
    expect(hosted()).toBe('false')
  })
})
