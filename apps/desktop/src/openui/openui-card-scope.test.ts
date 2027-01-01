// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

const css = readFileSync(resolve(dirname(fileURLToPath(import.meta.url)), 'lang-theme-card-set.css'), 'utf8')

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

  it('targets the card element itself and leaves its neighbours alone', () => {
    // The stylesheet is read above because jsdom has no cascade: it cannot say whether a rule
    // applies. It can say what a rule matches, and that is the half worth asserting in a DOM —
    // a rule that stopped naming the card, or started naming the grid's other children, fails here.
    document.body.innerHTML = `
      <div class="openui-intelligent-theme-portal">
        <div class="openui-intelligent-grid">
          <div class="openui-intelligent-card" data-card></div>
          <div data-plain></div>
        </div>
      </div>`

    const card = document.querySelector('[data-card]') as HTMLElement
    const plain = document.querySelector('[data-plain]') as HTMLElement

    // The photo-placeholder rule targets a `::before`, which `matches()` cannot take, so it is
    // held by the source check above and skipped here.
    const matching = selectors
      .filter(selector => selector.includes('.openui-intelligent-card') && !selector.includes('::before'))
      .map(selector => selector.replace(/\s+/g, ' '))

    expect(matching.length).toBeGreaterThan(0)
    for (const selector of matching) {
      expect(card.matches(selector)).toBe(true)
      expect(plain.matches(selector)).toBe(false)
    }
  })

  it('never re-declares the theme tokens the card rule would then leak', () => {
    const cardRule = css.slice(css.indexOf('.openui-intelligent-card'))
    const body = cardRule.slice(cardRule.indexOf('{'), cardRule.indexOf('}'))

    expect(body).not.toContain('tokens.canvas')
    expect(body).not.toContain('tokens.border')
    expect(body).not.toContain('--openui-')
  })
})
