import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'lang-theme-scope.css'), 'utf8')

/** The selectors of every rule in the stylesheet, without their declarations. */
const selectors = [...css.replace(/\/\*[\s\S]*?\*\//g, '').matchAll(/([^{}]+)\{/g)].map(match => match[1].trim())

describe('the card rule stays one named exception', () => {
  it('aims at the card class with these three rules and no others', () => {
    const cardRules = selectors.filter(selector => selector.includes('.openui-intelligent-card')).map(selector =>
      selector.replace(/\s+/g, ' ')
    )

    expect(cardRules).toEqual([
      "[class*='openui-intelligent-theme'] .openui-intelligent-card",
      "[class*='openui-intelligent-theme'] .openui-intelligent-grid > .openui-intelligent-card",
      "[class*='openui-intelligent-theme'] .openui-intelligent-grid:has(.iui-image) > .openui-intelligent-card:not(:has(.iui-image))::before"
    ])
  })

  it('never re-declares the theme tokens the card rule would then leak', () => {
    const cardRule = css.slice(css.indexOf('.openui-intelligent-card'))
    const body = cardRule.slice(cardRule.indexOf('{'), cardRule.indexOf('}'))

    expect(body).not.toContain('tokens.canvas')
    expect(body).not.toContain('tokens.border')
    expect(body).not.toContain('--openui-')
  })
})
