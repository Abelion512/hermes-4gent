import { describe, expect, it } from 'vitest'

import { OPENUI_CHOICE_MAX, type OpenUiChoice, openUiChoiceFromAttrs } from './openui-lang'

const choice = (attrs: Record<string, string>): OpenUiChoice => {
  const parsed = openUiChoiceFromAttrs(attrs)

  if (!parsed) {
    throw new Error(`not a choice: ${JSON.stringify(attrs)}`)
  }

  return parsed
}

describe('openui lang: what is not a choice', () => {
  it('drops a blank entry instead of drawing an empty card', () => {
    const parsed = openUiChoiceFromAttrs({ options: ' Satu | | Dua ' })

    expect(parsed?.options).toEqual(['Satu', 'Dua'])
  })

  it('refuses fewer than two options', () => {
    expect(openUiChoiceFromAttrs({ options: 'Satu' })).toBeNull()
    expect(openUiChoiceFromAttrs({ options: ' | ' })).toBeNull()
    expect(openUiChoiceFromAttrs({})).toBeNull()
  })

  it(`refuses more than ${OPENUI_CHOICE_MAX} options`, () => {
    const seven = Array.from({ length: OPENUI_CHOICE_MAX + 1 }, (_, index) => `P${index + 1}`).join('|')

    expect(openUiChoiceFromAttrs({ options: seven })).toBeNull()
  })

  it('refuses the same label twice', () => {
    expect(openUiChoiceFromAttrs({ options: 'Satu|Satu' })).toBeNull()
  })
})
