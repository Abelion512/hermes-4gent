/**
 * The core card against the real library, in jsdom.
 *
 * The bug this file exists for: the card read `Renderer` off the library package,
 * which does not export one, so it mounted a wrapper around `undefined` and drew
 * nothing while every program test passed. So this test asserts what a reader sees
 * — the card's own words — and that the paragraph's text is the fallback, never the
 * card, when the directive cannot be drawn.
 */
import { render, screen, waitFor } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { OpenUiCard } from './card'

const wizard = {
  version: '1',
  id: 'uji',
  kind: 'wizard',
  title: 'Siapkan rilis',
  steps: 'Jalankan tes|Minta review|Deploy'
}

describe('the core OpenUI card', () => {
  it('draws the card with the library, and the card carries its words', async () => {
    const { container } = render(<OpenUiCard attrs={wizard} fallback="::ui{...}" />)

    await waitFor(() => expect(screen.getByText('Siapkan rilis')).toBeTruthy(), { timeout: 5000 })

    const wrapper = container.querySelector('[data-openui="card"]')
    expect(wrapper, 'the wrapper says a card was drawn').toBeTruthy()
    expect(wrapper?.textContent ?? '', 'the card carries its steps').toContain('Jalankan tes')
    expect(wrapper?.getAttribute('data-openui-kind')).toBe('wizard')
  })

  it('keeps the paragraph text when the kind is not one it can draw', () => {
    const source = '::ui{kind="tidak-ada"}'
    const { container } = render(<OpenUiCard attrs={{ kind: 'tidak-ada' }} fallback={source} />)

    expect(screen.getByText(source)).toBeTruthy()
    expect(container.querySelector('[data-openui="unavailable"]')).toBeTruthy()
  })
})

describe('the card is read-only in chat', () => {
  it('leaves the library to disable its submit affordance, rather than faking a live button', async () => {
    const { container } = render(
      <OpenUiCard attrs={{ version: '1', id: 'x', kind: 'choice', title: 'Pilih', options: 'A|B' }} fallback="f" />
    )

    await waitFor(() => expect(container.querySelector('[data-openui="card"]')).toBeTruthy(), { timeout: 5000 })

    const submit = Array.from(container.querySelectorAll('[data-openui="card"] button')).find(button =>
      (button.textContent ?? '').includes('Kirim')
    ) as HTMLButtonElement | undefined

    expect(submit, 'the choice card draws its submit control').toBeTruthy()
    expect(submit?.disabled, 'and the library disables it because no action handler is wired').toBe(true)
  })
})
