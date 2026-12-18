import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

/**
 * Every OpenUI kind on a phone. The desktop lane proves the card draws; this proves it fits a
 * 390×844 screen without spilling out of the transcript — the width a reader actually has.
 *
 * The directives come from `agent/openui-cards.json`, the same file the grammar advertises, so a
 * kind that gains an attribute is measured here without editing the spec.
 */
const CATALOG = JSON.parse(readFileSync(new URL('../../../../agent/openui-cards.json', import.meta.url), 'utf8')) as {
  kinds: Array<{ example: string; kind: string }>
}

const PHONE = { width: 390, height: 844 }

test('every OpenUI kind fits a phone', async ({}, testInfo) => {
  test.setTimeout(1_500_000)

  await withWebapp('openui-phone', async (sandbox, provider, browser) => {
    for (const card of CATALOG.kinds) {
      provider.script(`U20-phone-${card.kind}`, [{ text: ['Ini kartunya.', `\n${card.example}\n`] }])
    }

    const out = process.env.AERO_E2E_OUT || testInfo.outputPath()
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({
      colorScheme: 'dark',
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      viewport: PHONE
    })
    const page = await context.newPage()
    const report: string[] = []

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      for (const card of CATALOG.kinds) {
        await send(page, `U20-phone-${card.kind} tampilkan kartu`)

        const root = page.locator('[data-openui="card"]').last()
        await expect(root, `the ${card.kind} card rendered on a phone`).toBeVisible({ timeout: 120_000 })

        const measured = await root.evaluate(element => {
          const box = element.getBoundingClientRect()
          // Anything wider than the card, or text that had to be clipped, is the finding.
          const widest = [...element.querySelectorAll('*')].reduce(
            (worst, node) => {
              const inner = node.getBoundingClientRect()

              return inner.width > worst.width ? { tag: node.tagName.toLowerCase(), width: Math.round(inner.width) } : worst
            },
            { tag: '', width: 0 }
          )

          return {
            clipped: [...element.querySelectorAll('*')].filter(node => node.scrollWidth > node.clientWidth + 1).length,
            height: Math.round(box.height),
            overflow: element.scrollWidth - element.clientWidth,
            right: Math.round(box.right),
            widest,
            width: Math.round(box.width)
          }
        })

        await root.screenshot({ path: join(out, `openui-${card.kind}-phone.png`) })
        report.push(
          `${card.kind}@phone width=${measured.width} right=${measured.right} overflow=${measured.overflow} ` +
            `clipped=${measured.clipped} height=${measured.height} widest=${measured.widest.tag}:${measured.widest.width}`
        )

        expect(measured.right, `${card.kind} stays inside the phone viewport`).toBeLessThanOrEqual(PHONE.width)
        expect(measured.overflow, `${card.kind} does not overflow its own box`).toBeLessThanOrEqual(0)
      }

      writeFileSync(join(out, 'openui-phone.txt'), `${report.join('\n')}\n`)
      console.log(`OPENUI PHONE >>>\n${report.join('\n')}`)
    } finally {
      await context.close()
    }
  })
})
