import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { describe, expect, it } from 'vitest'

/**
 * A row that scrolls with the scrollbar hidden needs something to click.
 *
 * `lang-theme-scope.css` gives a three-card row a 220px floor and hides its
 * scrollbar, on the assumption that `CardRowRails` draws chevrons over it. The
 * gallery renders the same programs without rails, so the same rule there left
 * a row that overflowed with no visible affordance and no button: on a narrow
 * window the third card was simply unreachable by pointer.
 *
 * These tests pin the gate rather than the numbers: the scroll-hiding rule must
 * only apply inside a host that declares itself a rail host, and the hosts that
 * declare it must be the ones that actually render the rails.
 */
const here = (name: string) => fileURLToPath(new URL(name, import.meta.url))
const read = (name: string) => readFileSync(here(name), 'utf8')

/** Every `selector { declarations }` pair whose selector mentions the card grid. */
function gridRules(css: string): Array<{ selector: string; declarations: string }> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: Array<{ selector: string; declarations: string }> = []

  for (const match of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].replace(/\s+/g, ' ').trim()

    if (selector.includes('openui-intelligent-grid')) {
      rules.push({ selector, declarations: match[2] })
    }
  }

  return rules
}

describe('rail host scope', () => {
  const css = read('lang-theme-scope.css')

  it('hides a card row’s scrollbar only inside a host that renders the rails', () => {
    const hiding = gridRules(css).filter(rule => /overflow-x\s*:\s*auto/.test(rule.declarations))

    // The rule has to exist: without it a three-card row squeezes to 3×0px on a
    // narrow window instead of scrolling, which is the bug the floor was for.
    expect(hiding.length).toBeGreaterThan(0)
    for (const rule of hiding) {
      expect(rule.selector).toContain('[data-openui-rail-host]')
    }
  })

  it('gates the webkit scrollbar rule on the same host', () => {
    const webkit = gridRules(css).filter(rule => rule.selector.includes('::-webkit-scrollbar'))

    expect(webkit.length).toBeGreaterThan(0)
    for (const rule of webkit) {
      expect(rule.selector).toContain('[data-openui-rail-host]')
    }
  })

  it('declares the host attribute exactly on the surfaces that render CardRowRails', () => {
    const railConsumers = ['lang-surface.tsx', 'openui-chat-surface.tsx']
    const railFree = ['intelligent-ui-surface.tsx']

    for (const file of railConsumers) {
      const source = read(file)

      expect(source, file).toContain('CardRowRails')
      expect(source, file).toContain("'data-openui-rail-host': ''")
    }

    // The gallery is the host the gate exists for: it draws the same programs and
    // no chevrons, so it must not claim to be a rail host.
    for (const file of railFree) {
      const source = read(file)

      expect(source, file).not.toContain('CardRowRails')
      expect(source, file).not.toContain('data-openui-rail-host')
    }
  })
})
