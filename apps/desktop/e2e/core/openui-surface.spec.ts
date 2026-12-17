/**
 * The OpenUI path in the running app: one choice answer drawn by the real
 * OpenUI library, photographed at desktop and phone width, plus the selected
 * state and the geometry around it.
 *
 * The path is on by default, so this spec sets nothing: what it photographs is
 * what a person sees. It also measures, at both widths, which elements inside
 * the card paint a fill and what the message's action row paints behind itself,
 * so a second filled box in the picture is either explained by these numbers or
 * fails the lane.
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
  return rgba ? Number(rgba[1]) : color === 'transparent' ? 0 : 1
}

test('the openui path draws its card in the running app', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('aero-openui', async (sandbox, provider, browser) => {
    provider.script(MARKER, [{ text: ['Ini kartunya.', `\n${DIRECTIVE}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } })
    const page = await context.newPage()

    /** Every element inside the card that paints a fill, and the action row's own paint chain. */
    const measurePaint = () =>
      page.evaluate(() => {
        const alpha = (color: string) => {
          const slash = /\/\s*([\d.]+)\s*\)/.exec(color)
          if (slash) return Number(slash[1])
          const rgba = /rgba?\([^)]*?,\s*([\d.]+)\s*\)$/.exec(color)
          return rgba ? Number(rgba[1]) : color === 'transparent' ? 0 : 1
        }
        const surfaceEl = [...document.querySelectorAll('[data-aero-openui="surface"]')].at(-1) as HTMLElement
        const actionsEl = [...document.querySelectorAll('.aui-message-actions-desktop')].at(-1) as HTMLElement
        const painted = [surfaceEl, ...surfaceEl.querySelectorAll('*')]
          .map(el => ({ el, style: getComputedStyle(el) }))
          .filter(({ style }) => alpha(style.backgroundColor) > 0.05)
          .map(({ el, style }) => {
            const box = el.getBoundingClientRect()
            return {
              cls: String(el.className ?? '').slice(0, 90),
              bg: style.backgroundColor,
              top: Math.round(box.top),
              bottom: Math.round(box.bottom),
              left: Math.round(box.left),
              right: Math.round(box.right)
            }
          })
        const chain: Array<Record<string, unknown>> = []
        let node: HTMLElement | null = actionsEl
        for (let i = 0; i < 4 && node; i += 1) {
          const style = getComputedStyle(node)
          const box = node.getBoundingClientRect()
          chain.push({
            tag: node.tagName,
            cls: String(node.className ?? '').slice(0, 90),
            bg: style.backgroundColor,
            bgAlpha: alpha(style.backgroundColor),
            border: `${style.borderTopWidth} ${style.borderTopStyle} ${style.borderTopColor}`,
            radius: style.borderTopLeftRadius,
            top: Math.round(box.top),
            bottom: Math.round(box.bottom),
            left: Math.round(box.left),
            right: Math.round(box.right)
          })
          node = node.parentElement
        }
        return { painted, chain }
      })

    const record = (label: string, value: unknown) => {
      const line = `${label}: ${JSON.stringify(value)}`
      // eslint-disable-next-line no-console -- the job log is where these numbers are read
      console.log(`openui paint audit ${line}`)
      writeFileSync(join(out, 'openui-paint-audit.txt'), `${line}\n`, { flag: 'a' })
    }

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
        return { surface: pick(surfaceEl), selected: selected ? pick(selected) : null, actions: pick(actionsEl) }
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

      const desktopPaint = await measurePaint()
      record('desktop', desktopPaint)
      // One option is selected, so exactly one thing inside the card may paint a fill.
      expect(desktopPaint.painted, 'only the selected option paints a fill inside the card, desktop').toHaveLength(1)
      // The action row is the app's own footer: it paints no background of its own.
      expect(desktopPaint.chain[0]!.bgAlpha, 'the action row paints no background, desktop').toBe(0)

      await page.screenshot({ path: join(out, 'openui-desktop-selected.png'), fullPage: true })

      await page.setViewportSize({ width: 390, height: 844 })
      await expect(page.locator('[data-aero-openui="surface"]').last()).toBeVisible()
      await page.screenshot({ path: join(out, 'openui-phone.png'), fullPage: true })

      const phonePaintBefore = await measurePaint()
      record('phone-before-click', phonePaintBefore)
      expect(
        phonePaintBefore.painted,
        'the phone layout keeps exactly the one fill the desktop selection painted'
      ).toHaveLength(1)

      await page.locator('[data-aero-openui="surface"] .openui-option-card').last().click()
      await expect(
        page.locator('[data-aero-openui="surface"] .openui-option-card--selected').last(),
        'the phone layout keeps the selected state'
      ).toBeVisible({ timeout: 60_000 })

      // The deselected row fades its fill out over 160ms, so the moment after the click
      // two rows paint; waiting for one is waiting for the crossfade to finish.
      await expect
        .poll(async () => (await measurePaint()).painted.length, {
          message: 'the phone crossfade ends with exactly one filled option',
          timeout: 15_000
        })
        .toBe(1)

      const phonePaint = await measurePaint()
      record('phone-after-click', phonePaint)
      expect(phonePaint.painted, 'one pick means one filled option, phone').toHaveLength(1)
      expect(phonePaint.chain[0]!.bgAlpha, 'the action row paints no background, phone').toBe(0)

      await page.screenshot({ path: join(out, 'openui-phone-selected.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})

/** The themes the owner asked for: the app default, and the two paper skins. */
const THEMES: Array<{ key: string; label: string }> = [
  { key: 'nous', label: 'nous (default dark)' },
  { key: 'paper', label: 'paper (Paper Gray)' },
  { key: 'paper-warm', label: 'paper-warm' }
]

test('the selected option reads against its surface in every theme', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('aero-openui-themes', async (sandbox, provider, browser) => {
    provider.script(MARKER, [{ text: ['Ini kartunya.', `\n${DIRECTIVE}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })
    const table: string[] = []
    const failures: string[] = []

    for (const theme of THEMES) {
      const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } })
      const page = await context.newPage()

      try {
        await page.goto(webappLaunchLink(sandbox))
        await expect(composer(page)).toBeVisible({ timeout: 120_000 })

        // The Webapp takes its skin from the gateway (`gateway.ready` / `skin.changed`),
        // not from the desktop's localStorage, so the skin is switched the way a person
        // switches it: the app's own /skin command.
        await send(page, `/skin ${theme.key}`)
        await page.waitForTimeout(2000)

        await send(page, `${MARKER} tampilkan kartu`)

        const surface = page.locator('[data-aero-openui="surface"]').last()
        await expect(surface, `the surface rendered in ${theme.label}`).toBeVisible({ timeout: 120_000 })

        const options = surface.locator('.openui-option-card')
        await expect(options.first(), `the options drew in ${theme.label}`).toBeVisible({ timeout: 120_000 })
        await expect(options, `one card per option in ${theme.label}`).toHaveCount(OPTIONS)

        await options.first().click()
        const picked = surface.locator('.openui-option-card--selected').last()
        await expect(picked, `the pick registered in ${theme.label}`).toBeVisible({ timeout: 60_000 })

        // Settle on two equal readings rather than on a threshold: the card transitions
        // its background over 160ms and an early read is the transparent start of it.
        await expect
          .poll(
            async () => {
              const [first, second] = await Promise.all([
                picked.evaluate(el => getComputedStyle(el).backgroundColor),
                picked.evaluate(el => getComputedStyle(el).backgroundColor)
              ])
              return first === second ? first : null
            },
            { message: `the selected fill settles in ${theme.label}`, timeout: 15_000 }
          )
          .not.toBeNull()

        const numbers = await page.evaluate(() => {
          const surfaceEl = [...document.querySelectorAll('[data-aero-openui="surface"]')].at(-1) as HTMLElement
          const selected = surfaceEl.querySelector('.openui-option-card--selected') as HTMLElement
          const unselected = [...surfaceEl.querySelectorAll('.openui-option-card')].find(
            el => !el.classList.contains('openui-option-card--selected')
          ) as HTMLElement

          // The browser converts whatever notation the theme printed into sRGB for us.
          const canvas = document.createElement('canvas')
          canvas.width = 1
          canvas.height = 1
          const ctx = canvas.getContext('2d')!
          const toRgba = (color: string) => {
            ctx.clearRect(0, 0, 1, 1)
            ctx.fillStyle = color
            ctx.fillRect(0, 0, 1, 1)
            const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data
            return { r: r!, g: g!, b: b!, a: a! / 255 }
          }
          const over = (fg: { r: number; g: number; b: number; a: number }, bg: { r: number; g: number; b: number }) => ({
            r: fg.r * fg.a + bg.r * (1 - fg.a),
            g: fg.g * fg.a + bg.g * (1 - fg.a),
            b: fg.b * fg.a + bg.b * (1 - fg.a)
          })
          // WCAG relative luminance of an opaque sRGB colour.
          const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
            const channel = (value: number) => {
              const c = value / 255
              return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
            }
            return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
          }

          // The card itself is transparent; the surface behind it is the first ancestor that paints.
          let backdropEl: HTMLElement | null = surfaceEl
          while (backdropEl && toRgba(getComputedStyle(backdropEl).backgroundColor).a < 0.9) {
            backdropEl = backdropEl.parentElement
          }
          const backdrop = backdropEl ? toRgba(getComputedStyle(backdropEl).backgroundColor) : { r: 0, g: 0, b: 0, a: 1 }
          const backdropRgb = { r: backdrop.r, g: backdrop.g, b: backdrop.b }

          const surfaceOwn = toRgba(getComputedStyle(surfaceEl).backgroundColor)
          const surfaceRgb = over(surfaceOwn, backdropRgb)
          const selectedOwn = toRgba(getComputedStyle(selected).backgroundColor)
          const selectedRgb = over(selectedOwn, surfaceRgb)
          const unselectedOwn = toRgba(getComputedStyle(unselected).backgroundColor)
          const unselectedRgb = over(unselectedOwn, surfaceRgb)

          const rgb = (c: { r: number; g: number; b: number }) =>
            `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`

          return {
            surface: rgb(surfaceRgb),
            selected: rgb(selectedRgb),
            unselected: rgb(unselectedRgb),
            surfaceL: Number(luminance(surfaceRgb).toFixed(4)),
            selectedL: Number(luminance(selectedRgb).toFixed(4)),
            unselectedL: Number(luminance(unselectedRgb).toFixed(4)),
            selectedVsSurface: Number(Math.abs(luminance(selectedRgb) - luminance(surfaceRgb)).toFixed(4)),
            selectedVsUnselected: Number(Math.abs(luminance(selectedRgb) - luminance(unselectedRgb)).toFixed(4)),
            // WCAG contrast ratio, (lighter + 0.05) / (darker + 0.05): the same step in
            // relative luminance reads very differently on a dark and a dim surface.
            contrastSelectedVsSurface: Number(
              (
                (Math.max(luminance(selectedRgb), luminance(surfaceRgb)) + 0.05) /
                (Math.min(luminance(selectedRgb), luminance(surfaceRgb)) + 0.05)
              ).toFixed(3)
            ),
            contrastSelectedVsUnselected: Number(
              (
                (Math.max(luminance(selectedRgb), luminance(unselectedRgb)) + 0.05) /
                (Math.min(luminance(selectedRgb), luminance(unselectedRgb)) + 0.05)
              ).toFixed(3)
            ),
            // The shape of the marker, and whether rounding it moved the row.
            selectedRadius: getComputedStyle(selected).borderTopLeftRadius,
            selectedBorderWidth: getComputedStyle(selected).borderTopWidth,
            selectedBorderColor: getComputedStyle(selected).borderTopColor,
            selectedHeight: Math.round(selected.getBoundingClientRect().height),
            unselectedHeight: Math.round(unselected.getBoundingClientRect().height)
          }
        })

        table.push(`${theme.key}\t${JSON.stringify(numbers)}`)
        writeFileSync(join(out, 'openui-themes.txt'), `${table.join('\n')}\n`)
        // eslint-disable-next-line no-console -- the job log is where these numbers are read
        console.log(`openui theme ${theme.key}: ${JSON.stringify(numbers)}`)

        await page.screenshot({ path: join(out, `openui-${theme.key}-desktop-selected.png`), fullPage: true })

        if (theme.key === 'paper') {
          await page.setViewportSize({ width: 390, height: 844 })
          await expect(page.locator('[data-aero-openui="surface"]').last()).toBeVisible()
          await page.screenshot({ path: join(out, `openui-${theme.key}-phone-selected.png`), fullPage: true })
        }

        // The owner's shape call: a pill marker, no border, and the 44px floor intact.
        expect(numbers.selectedRadius, `the selected marker is a pill in ${theme.label}`).toBe('999px')
        expect(alphaOf(numbers.selectedBorderColor), `the selected marker draws no border in ${theme.label}`).toBe(0)
        expect(numbers.selectedHeight, `the selected row keeps the 44px floor in ${theme.label}`).toBeGreaterThanOrEqual(
          44
        )
        expect(numbers.selectedHeight, `rounding the marker does not change the row height in ${theme.label}`).toBe(
          numbers.unselectedHeight
        )

        if (numbers.selectedVsSurface <= 0.02 || numbers.selectedVsUnselected <= 0.02) {
          failures.push(
            `${theme.label}: selected vs surface ${numbers.selectedVsSurface}, selected vs unselected ${numbers.selectedVsUnselected}`
          )
        }
      } finally {
        await context.close()
      }
    }

    // Every skin is measured before anything is asserted, so one bad skin still leaves
    // the other two's numbers in the artifact instead of stopping the run at the first.
    expect(failures, 'the selected option stands away from its surface and from an unselected row').toEqual([])
  })
})
