// @vitest-environment jsdom
import { library, ThemeProvider } from '@openuidev/intelligent-ui-library'
import { Renderer } from '@openuidev/react-lang'
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { openUiChoiceFromAttrs } from './openui-lang'
import { intelligentUiLangForChoice } from './intelligent-ui-surface'

async function mountChoice(multiple: string) {
  const choice = openUiChoiceFromAttrs({
    title: 'Pilih',
    options: 'Satu|Dua',
    multiple
  })

  expect(choice).not.toBeNull()
  const { container } = render(
    <ThemeProvider mode="dark">
      <Renderer response={intelligentUiLangForChoice(choice!)} library={library} />
    </ThemeProvider>
  )

  await waitFor(() => expect(container.querySelectorAll('[role="button"]')).toHaveLength(2))

  return {
    satu: screen.getByRole('button', { name: 'Satu' }),
    dua: screen.getByRole('button', { name: 'Dua' })
  }
}

afterEach(() => {
  cleanup()
})

describe('Intelligent UI choice interactions', () => {
  it('replaces a single selection and lets the selected option toggle off', async () => {
    const { satu, dua } = await mountChoice('false')

    await act(async () => {
      fireEvent.click(satu)
    })
    await waitFor(() => expect(satu.getAttribute('aria-pressed')).toBe('true'))
    expect(dua.getAttribute('aria-pressed')).toBe('false')

    await act(async () => {
      fireEvent.click(dua)
    })
    await waitFor(() => expect(dua.getAttribute('aria-pressed')).toBe('true'))
    expect(satu.getAttribute('aria-pressed')).toBe('false')

    await act(async () => {
      fireEvent.click(dua)
    })
    await waitFor(() => expect(dua.getAttribute('aria-pressed')).toBe('false'))
  }, 20_000)

  it('toggles each multiple choice independently', async () => {
    const { satu, dua } = await mountChoice('true')

    await act(async () => {
      fireEvent.click(satu)
    })
    await waitFor(() => expect(satu.getAttribute('aria-pressed')).toBe('true'))

    await act(async () => {
      fireEvent.click(dua)
    })
    await waitFor(() => expect(dua.getAttribute('aria-pressed')).toBe('true'))
    expect(satu.getAttribute('aria-pressed')).toBe('true')

    await act(async () => {
      fireEvent.keyDown(satu, { key: 'Enter' })
    })
    await waitFor(() => expect(satu.getAttribute('aria-pressed')).toBe('false'))
    expect(dua.getAttribute('aria-pressed')).toBe('true')
  }, 20_000)
})
