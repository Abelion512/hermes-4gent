import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

/**
 * Every OpenUI kind on a phone. The desktop pass proves the card draws; this proves it fits a
 * 390×844 screen without spilling out of the transcript — the width a reader actually has.
 *
 * The directives come from `agent/openui-cards.json`, the same file the grammar advertises, so a
 * kind that gains an attribute is measured here without editing the spec.
 *
 * One kind's trouble must not hide the other ten: every kind is measured, the numbers go to
 * `openui-phone.txt`, and the assertions run once at the end over the whole table.
 */
const CATALOG = JSON.parse(readFileSync(new URL('../../../../agent/openui-cards.json', import.meta.url), 'utf8')) as {
  kinds: Array<{ example: string; kind: string }>
}

const PHONE = { width: 390, height: 844 }

test('every OpenUI kind fits a phone', async ({}, testInfo) => {
  test.setTimeout(1_800_000)

  await withWebapp('openui-phone', async (sandbox, provider, browser) => {
    for (const card of CATALOG.kinds) {
      provider.script(`U20-phone-${card.kind}`, [{ text: ['Ini kartunya.', `\n${card.example}\n`] }])
    }

    const out = process.env.AERO_E2E_OUT || testInfo.outputPath()
    mkdirSync(out, { recursive: true })
    // Written line by line: a pass that runs out of time still leaves the numbers it took.
    const table = join(out, 'openui-phone.txt')
    writeFileSync(table, '')
    const note = (line: string) => {
      report.push(line)
      appendFileSync(table, `${line}\n`)
    }

    const context = await browser.newContext({
      colorScheme: 'dark',
      deviceScaleFactor: 2,
      hasTouch: true,
      isMobile: true,
      viewport: PHONE
    })
    const page = await context.newPage()
    const report: string[] = []
    const broken: string[] = []
    const undrawn: string[] = []

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 180_000 })

      for (const card of CATALOG.kinds) {
        await send(page, `U20-phone-${card.kind} tampilkan kartu`)

        // The wrapper mounts as `loading` and turns into the library's own subtree; the
        // thread also skips layout for off-screen rows (`content-visibility:auto`), so a
        // card only has a real body once it is on screen.
        // Did the answer itself arrive? That separates "the card never drew" from "the turn never
        // came back", and it is the only way to read a red lane without the screenshots.
        // `isVisible()` answers about right now, so both checks wait explicitly: an answer that
        // has not come back yet is not a card that failed to draw.
        const answered = await page
          .getByText('Ini kartunya.')
          .last()
          .waitFor({ state: 'visible', timeout: 45_000 })
          .then(() => true)
          .catch(() => false)
        const drawn = page.locator(`[data-openui-kind="${card.kind}"][data-openui="card"]`).last()
        const onScreen = await drawn
          .waitFor({ state: 'visible', timeout: 45_000 })
          .then(() => drawn.scrollIntoViewIfNeeded({ timeout: 20_000 }).then(() => true))
          .catch(() => false)

        if (!onScreen) {
          const state = await page.evaluate(kind => {
            const all = [...document.querySelectorAll(`[data-openui-kind="${kind}"]`)].map(node =>
              node.getAttribute('data-openui')
            )

            return all.length ? all.join(',') : 'absent'
          }, card.kind)

          note(`${card.kind}@phone NOT DRAWN (answer=${answered ? 'yes' : 'no'} states=${state})`)
          undrawn.push(`${card.kind}: ${state}`)

          continue
        }

        await expect
          .poll(async () => Math.round((await drawn.boundingBox())?.height ?? 0), {
            message: `${card.kind} has a laid-out body`,
            timeout: 30_000
          })
          .toBeGreaterThan(24)

        const measured = await drawn.evaluate(element => {
          const box = element.getBoundingClientRect()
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
            innerOverflow: element.scrollWidth - element.clientWidth,
            pageWidth: Math.round(document.documentElement.scrollWidth),
            widest,
            width: Math.round(box.width)
          }
        })

        await drawn.screenshot({ path: join(out, `openui-${card.kind}-phone.png`) })
        note(
          `${card.kind}@phone width=${measured.width} height=${measured.height} ` +
            `innerOverflow=${measured.innerOverflow} clipped=${measured.clipped} pageWidth=${measured.pageWidth} ` +
            `widest=${measured.widest.tag}:${measured.widest.width}`
        )

        if (measured.width > PHONE.width) {
          broken.push(`${card.kind}: card is ${measured.width}px wide on a ${PHONE.width}px screen`)
        }

        if (measured.innerOverflow > 0) {
          broken.push(`${card.kind}: overflows its own box by ${measured.innerOverflow}px`)
        }

        if (measured.pageWidth > PHONE.width + 1) {
          broken.push(`${card.kind}: the page scrolls sideways to ${measured.pageWidth}px`)
        }
      }

      console.log(`OPENUI PHONE >>>\n${report.join('\n')}`)

      expect(report, 'every kind was measured on a phone').toHaveLength(CATALOG.kinds.length)
      expect(undrawn, 'every kind reached the screen').toEqual([])
      expect(broken, 'every kind fits a phone').toEqual([])
    } finally {
      await context.close()
    }
  })
})
