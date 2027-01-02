// @vitest-environment jsdom
/**
 * Failure is a state, not a blank card.
 *
 * These tests hold the three things the error surface promises: the notice says
 * what failed in words a reader can use, the answer's own words stay on screen
 * under it, and the retry button really tries again instead of re-drawing the
 * same failure. The OpenUI packages are stubbed, so the tests run without them
 * installed and can count how often the program was drawn.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { failureDetail, OpenUiLangSurface, resetLangParts } from './lang-surface'

const stub = vi.hoisted(() => ({
  /** What the stubbed renderer reports through `onError`, or null to draw. */
  error: null as null | string,
  /** The chunk that will not load: the renderer's theme wrapper. */
  failComponentsLoad: false,
  /** How many times the renderer was asked to draw. */
  renders: 0
}))

const composer = vi.hoisted(() => ({ submit: vi.fn((_sessionId: null | string, _text: string) => true) }))

vi.mock('@hermes/plugin-sdk', () => ({ host: { composer } }))

vi.mock('@openuidev/react-lang', async () => {
  const React = await import('react')

  return {
    Renderer: (props: {
      initialState?: Record<string, unknown>
      onAction?: (event: { params?: Record<string, unknown>; type: string }) => void
      onError?: (errors: { message: string }[]) => void
      onStateUpdate?: (state: Record<string, unknown>) => void
      response: string
    }) => {
      stub.renders += 1

      React.useEffect(() => {
        if (stub.error) {
          props.onError?.([{ message: stub.error }])
        }
      }, [props])

      // The library's own hand-off, as the real renderer reports it when a program's
      // button carries `@ToAssistant`.
      return React.createElement(
        'div',
        { 'data-stub': 'drawn', 'data-stub-initial': JSON.stringify(props.initialState ?? null) },
        props.response,
        React.createElement(
          'button',
          {
            'data-stub-state': '',
            onClick: () => props.onStateUpdate?.({ tab: 2 }),
            type: 'button'
          },
          'state'
        ),
        React.createElement(
          'button',
          {
            'data-stub-handoff': '',
            onClick: () => props.onAction?.({ params: { message: 'Bantu saya' }, type: 'continue_conversation' }),
            type: 'button'
          },
          'handoff'
        )
      )
    }
  }
})

vi.mock('@openuidev/react-components', async () => {
  if (stub.failComponentsLoad) {
    throw new Error('Failed to fetch dynamically imported module')
  }

  const React = await import('react')

  return {
    ThemeProvider: (props: { children?: unknown }) => React.createElement(React.Fragment, null, props.children as never)
  }
})

vi.mock('./lang-library', () => ({ langLibrary: {}, runLibraryAction: () => false }))
vi.mock('./lang-theme', () => ({ langDarkTheme: {}, langLightTheme: {} }))

const PROGRAM = 'root = Card(title: "Halo")'

function draw(props: { sessionId?: null | string; streaming?: boolean } = {}) {
  return render(<OpenUiLangSurface fallback={<p>kata asli</p>} lang={PROGRAM} {...props} />)
}

beforeEach(() => {
  composer.submit.mockClear()
  composer.submit.mockReturnValue(true)
  resetLangParts()
  stub.error = null
  stub.failComponentsLoad = false
  stub.renders = 0
})

afterEach(() => {
  cleanup()
})

describe('OpenUiLangSurface failure', () => {
  it('draws the program and says nothing when nothing failed', async () => {
    const { baseElement } = draw()

    expect(await screen.findByText(PROGRAM)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(baseElement.querySelector('[data-openui-lang="ready"]')).toBeTruthy()
  })

  it('says what the library rejected, keeps the source words, and offers one retry', async () => {
    stub.error = 'Unknown component Chart'

    const { baseElement } = draw()

    const alert = await screen.findByRole('alert')

    expect(alert.textContent).toContain('Tampilan ini gagal digambar.')
    expect(alert.textContent).toContain('Unknown component Chart')
    expect(alert.getAttribute('data-openui-lang-failure')).toBe('program')
    expect(screen.getByText('kata asli')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeTruthy()
    expect(baseElement.querySelector('[data-openui-lang="rejected"]')).toBeTruthy()
  })

  it('parses the program again when the reader retries, and clears the notice', async () => {
    stub.error = 'Unknown component Chart'

    draw()
    await screen.findByRole('alert')

    const drawnBefore = stub.renders

    stub.error = null
    fireEvent.click(screen.getByRole('button', { name: 'Coba lagi' }))

    expect(await screen.findByText(PROGRAM)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
    expect(stub.renders).toBeGreaterThan(drawnBefore)
  })

  it('never flashes the notice over a program that is still arriving', async () => {
    stub.error = 'Incomplete program'

    draw({ streaming: true })

    expect(await screen.findByText(PROGRAM)).toBeTruthy()
    expect(screen.queryByRole('alert')).toBeNull()
  })
})

describe('failureDetail', () => {
  it('keeps one readable line and counts the rest', () => {
    expect(failureDetail([{ message: ' a\n b ' }, { message: 'c' }])).toBe('a b (+1 lagi)')
  })

  it('clips a message that would not fit a transcript row', () => {
    expect(failureDetail([{ message: 'x'.repeat(200) }])).toHaveLength(160)
  })

  it('says nothing when the library gave no words', () => {
    expect(failureDetail([])).toBe('')
  })
})

describe('the state a program keeps across a remount', () => {
  it('hands the renderer the saved values and reports every change', async () => {
    const onStateUpdate = vi.fn()

    const { baseElement } = render(
      <OpenUiLangSurface
        fallback={<p>kata asli</p>}
        initialState={{ tab: 1 }}
        lang={PROGRAM}
        onStateUpdate={onStateUpdate}
      />
    )

    await screen.findByText('handoff')

    // The card mounts with what the reader left behind, not with the program's defaults.
    expect(baseElement.querySelector('[data-stub]')?.getAttribute('data-stub-initial')).toBe('{"tab":1}')

    fireEvent.click(screen.getByText('state'))

    expect(onStateUpdate).toHaveBeenCalledWith({ tab: 2 })
  })
})

describe('OpenUiLangSurface hand-off', () => {
  it("submits a program's hand-off to the chat that owns the card", async () => {
    draw({ sessionId: 'sess-7' })

    fireEvent.click(await screen.findByText('handoff'))

    await waitFor(() => expect(composer.submit).toHaveBeenCalledWith('sess-7', 'Bantu saya'))
    expect(screen.queryByText(/Jawaban tidak terkirim/)).toBeNull()
  })

  it('says on screen when the composer refuses the hand-off', async () => {
    composer.submit.mockReturnValue(false)

    const { baseElement } = draw({ sessionId: 'sess-7' })

    fireEvent.click(await screen.findByText('handoff'))

    expect(await screen.findByText(/Jawaban tidak terkirim/)).toBeTruthy()
    expect(baseElement.querySelector('[data-openui-lang="refused"]')).toBeTruthy()
  })
})

// Last on purpose: this case re-mocks the renderer chunk with a factory that throws,
// and that rejection is cached for the rest of the file. Any later test that needs the
// surface to draw would render the loading state forever.
describe('OpenUiLangSurface load failure', () => {
  it('offers a retry when the renderer itself cannot load', async () => {
    stub.failComponentsLoad = true
    vi.resetModules()
    // The surface is imported statically above, so resetting the registry alone would
    // keep the already-resolved theme wrapper. Re-mock the chunk to fail and import the
    // surface again, so this case really exercises the load-failure path.
    vi.doMock('@openuidev/react-components', () => {
      throw new Error('Failed to fetch dynamically imported module')
    })

    const fresh = await import('./lang-surface')

    render(<fresh.OpenUiLangSurface fallback={<p>kata asli</p>} lang={PROGRAM} />)

    const alert = await screen.findByRole('alert')

    expect(alert.textContent).toContain('Tampilan ini tidak bisa dimuat.')
    expect(alert.getAttribute('data-openui-lang-failure')).toBe('load')
    expect(screen.getByText('kata asli')).toBeTruthy()
    expect(screen.getByRole('button', { name: 'Coba lagi' })).toBeTruthy()
  })
})
