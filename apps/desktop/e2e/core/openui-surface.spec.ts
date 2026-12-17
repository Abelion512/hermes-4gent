/**
 * The OpenUI path in the running app: one choice answer drawn by the real
 * OpenUI library, photographed at desktop and phone width, plus the selected
 * state and the distance from the card to the message's action row.
 *
 * The path is on by default, so this spec sets nothing: what it photographs is
 * what a person sees. It also measures the surface box against the message
 * footer box, so "the action row sits under the card, it does not overlap it"
 * is a number in the log instead of a reading of the picture.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

/** The CI job points this at a directory it uploads; locally it lands in the test's output dir. */
const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

const MARKER = 'U13-aeroopenui'
const DIRECTIVE =
  '::openui{title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date"}'
const OPTIONS = 3

/** The alpha of a computed colour, whichever notation the browser printed. */
const alphaOf = (color: string): number => {
  const slash = /\/\s*([\d.]+)\s*\)/.exec(color)
  if (slash) {
    return Number(slash[1])
  }
  const rgba = /rgba?\([^)]*?,\s*([\d.]+)\s*\)$/.exec(color)
  return rgba ? Number(rgba[1]) : 1
}

test('the openui path draws its card in the running app', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('aero-openui', async (sandbox, provider, browser) => {
    provider.script(MARKER, [{ text: ['Ini kartunya.', `\n${DIRECTIVE}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${MARKER} tampilkan kartu`)

      const surface = page.locator('[data-aero-openui="surface"]').last()
      await expect(surface, 'the OpenUI surface rendered').toBeVisible({ timeout: 120_000 })

      const options = surface.locator('.openui-option-card')
      await expect(options.first(), 'the OpenUI library drew the options').toBeVisible({ timeout: 120_000 })
      await expect(options, 'one card per option').toHaveCount(OPTIONS)

      await page.screenshot({ path: join(out, 'openui-desktop.png'), fullPage: true })

      await options.first().click()
      const picked = page.locator('[data-aero-openui="surface"] .openui-option-card--selected').last()
      await expect(picked, 'the picked option reads as selected').toBeVisible({ timeout: 60_000 })

      // The card transitions its background over 160ms, so a computed style read the
      // instant the class lands is still the transparent start of that transition.
      await expect
        .poll(async () => alphaOf(await picked.evaluate(el => getComputedStyle(el).backgroundColor)), {
          message: 'the selected option settles on a visible fill',
          timeout: 10_000
        })
        .toBeGreaterThan(0.05)

      // The message's action row is the row that carries the time and the icons.
      const actions = page.locator('.aui-message-actions-desktop').last()
      await expect(actions).toBeVisible({ timeout: 60_000 })

      const boxes = await page.evaluate(() => {
        const surfaceEl = [...document.querySelectorAll('[data-aero-openui="surface"]')].at(-1) as HTMLElement
        const actionsEl = [...document.querySelectorAll('.aui-message-actions-desktop')].at(-1) as HTMLElement
        const selected = surfaceEl.querySelector('.openui-option-card--selected') as HTMLElement | null
        const pick = (el: Element) => {
          const box = el.getBoundingClientRect()
          const style = getComputedStyle(el)
          return {
            top: Math.round(box.top),
            bottom: Math.round(box.bottom),
            left: Math.round(box.left),
            right: Math.round(box.right),
            background: style.backgroundColor,
            border: style.borderTopWidth,
            radius: style.borderTopLeftRadius
          }
        }
        return {
          surface: pick(surfaceEl),
          selected: selected ? pick(selected) : null,
          actions: pick(actionsEl)
        }
      })

      const gap = boxes.actions.top - boxes.surface.bottom
      const line = `openui geometry: surface=${JSON.stringify(boxes.surface)} selected=${JSON.stringify(boxes.selected)} actions=${JSON.stringify(boxes.actions)} gap=${gap}`
      // eslint-disable-next-line no-console -- the job log is where these numbers are read
      console.log(line)
      writeFileSync(join(out, 'openui-geometry.txt'), `${line}\n`)

      // The action row follows the card in the flow; it must not sit on top of it.
      expect(gap, 'the action row starts at or below the card, never on top of it').toBeGreaterThanOrEqual(0)
      expect(boxes.selected, 'the selected option was measured').not.toBeNull()
      expect(
        alphaOf(boxes.selected!.background),
        'the selected option carries a fill, not the page background'
      ).toBeGreaterThan(0.05)

      await page.screenshot({ path: join(out, 'openui-desktop-selected.png'), fullPage: true })

      await page.setViewportSize({ width: 390, height: 844 })
      await expect(page.locator('[data-aero-openui="surface"]').last()).toBeVisible()
      await page.screenshot({ path: join(out, 'openui-phone.png'), fullPage: true })

      await page.locator('[data-aero-openui="surface"] .openui-option-card').last().click()
      await expect(
        page.locator('[data-aero-openui="surface"] .openui-option-card--selected').last(),
        'the phone layout keeps the selected state'
      ).toBeVisible({ timeout: 60_000 })
      await page.screenshot({ path: join(out, 'openui-phone-selected.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})
