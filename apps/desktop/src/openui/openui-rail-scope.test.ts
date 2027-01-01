// @vitest-environment jsdom
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

import { cleanup, render } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it } from 'vitest'

import { CardRowRails } from './openui-card-rail'

/**
 * A row that scrolls with the scrollbar hidden needs something to click.
 *
 * `lang-theme-scope.css` gives a three-card row a 220px floor and hides its
 * scrollbar, on the assumption that `CardRowRails` draws chevrons over it. The
 * gallery renders the same programs without rails, so the same rule there left
 * a row that overflowed with no visible affordance and no button: on a narrow
 * window the third card was simply unreachable by pointer.
 *
 * The rules reach the row through `data-iui-rail-row`, which `CardRowRails` puts
 * on every row it manages, rather than through the library's own class: this
 * directory may not style a library element (`intelligent-ui-boundary.test.ts`).
 *
 * These tests pin the gate rather than the numbers: the scroll-hiding rule must
 * only apply inside a host that declares itself a rail host, the hosts that
 * declare it must be the ones that actually render the rails, and the attribute
 * the CSS keys on must be one the rail actually sets.
 */
const here = (name: string) => fileURLToPath(new URL(name, import.meta.url))
const read = (name: string) => readFileSync(here(name), 'utf8')

/** Every `selector { declarations }` pair whose selector carries the row attribute. */
function rowRules(css: string): Array<{ selector: string; declarations: string }> {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')
  const rules: Array<{ selector: string; declarations: string }> = []

  for (const match of withoutComments.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
    const selector = match[1].replace(/\s+/g, ' ').trim()

    if (selector.includes('[data-iui-rail-row]')) {
      rules.push({ selector, declarations: match[2] })
    }
  }

  return rules
}

afterEach(() => {
  cleanup()
  document.body.innerHTML = ''
})

describe('rail host scope', () => {
  const css = read('lang-theme-scope.css')

  it('keys the row rules on our own attribute, not on the library’s class', () => {
    // Naming a library element here is what the boundary guard forbids, and it is the
    // reason these two rules moved onto an attribute this directory owns.
    expect(css).not.toContain('openui-intelligent-grid')
    expect(rowRules(css).length).toBeGreaterThan(0)
  })

  it('hides a card row’s scrollbar only inside a host that renders the rails', () => {
    const hiding = rowRules(css).filter(rule => /overflow-x\s*:\s*auto/.test(rule.declarations))

    // The rule has to exist: it is what keeps the scrollbar out of the row's own
    // box. The floor in the same block is what stops a three-card row squeezing to
    // 3×0px on a narrow window; this rule only hides the bar that floor makes
    // scroll, so the cards stay the only boxes on screen.
    //
    // Read as source on purpose: jsdom has no layout engine, so no computed style
    // can tell whether a bar is drawn. What the rule does is asserted on behaviour
    // in `openui-card-rail.test.tsx`, where the rails appear and scroll.
    expect(hiding.length).toBeGreaterThan(0)
    for (const rule of hiding) {
      expect(rule.selector).toContain('[data-openui-rail-host]')
    }
  })

  it('gates the webkit scrollbar rule on the same host', () => {
    const webkit = rowRules(css).filter(rule => rule.selector.includes('::-webkit-scrollbar'))

    expect(webkit.length).toBeGreaterThan(0)
    for (const rule of webkit) {
      expect(rule.selector).toContain('[data-openui-rail-host]')
    }
  })

  it('gives a phone one column, written after the floor that would otherwise win', () => {
    // jsdom has no layout and does not evaluate media queries, so this pins the two things the
    // cascade needs instead of a computed column count: the phone rule exists, it uses the same
    // selector as the floor, and it comes later in the file. Equal specificity and `!important`
    // on both sides mean order is the only thing that decides, and #56's (0,3,0) phone rule
    // loses to the (0,4,0) floor no matter what its own media query says.
    const css = read('lang-theme-scope.css')
    const phone = css.slice(css.indexOf('@media (max-width: 640px)'))

    expect(css.indexOf('minmax(220px, 1fr)')).toBeGreaterThan(-1)
    expect(phone).toContain('[data-iui-rail-row]')
    expect(phone).toContain('minmax(0, 1fr) !important')
    expect(css.indexOf('minmax(220px, 1fr)')).toBeLessThan(css.indexOf('minmax(0, 1fr)'))
  })

  it('marks every row it manages, so the rules have something to match', () => {
    // The attribute is what the CSS keys on, and the row only gets it while the component runs:
    // reading the source would pass even if `setAttribute` were never called during a render.
    const container = document.createElement('div')

    container.innerHTML = '<div class="openui-intelligent-grid"><div>a card</div></div>'
    document.body.append(container)

    const row = container.querySelector('.openui-intelligent-grid')

    render(createElement(CardRowRails, { containerRef: { current: container } }))

    expect(row?.hasAttribute('data-iui-rail-row')).toBe(true)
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
