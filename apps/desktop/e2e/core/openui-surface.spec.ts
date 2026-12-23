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
          if (slash) {
            return Number(slash[1])
          }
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

      // C marks a pick with weight and ink, not with a fill: the chosen label is
      // heavier and in full ink, and the other rows are lighter and quieter.
      await expect
        .poll(
          // Read the live document on every attempt. A handle resolved a moment ago can be
          // detached by the surface's own re-render before the style is read, and a detached
          // node reports no weight at all: that is "not settled yet", not a failed look.
          async () =>
            page.evaluate(() => {
              const surfaceEl = [...document.querySelectorAll('[data-aero-openui="surface"]')].at(-1)
              const label = surfaceEl?.querySelector('.openui-option-card--selected .openui-option-card__title, .openui-option-card--selected .openui-option-cards-title')

              return label instanceof HTMLElement && label.isConnected ? getComputedStyle(label).fontWeight : null
            }),
          { message: 'the chosen label settles on its weight', timeout: 10_000 }
        )
        .toBe('600')

      // C's second mark is ink: the chosen label is in full ink, the other rows quieter.
      const inks = await page.evaluate(() => {
        const alpha = (color: string) => {
          const slash = /\/\s*([\d.]+)\s*\)/.exec(color)
          if (slash) {
            return Number(slash[1])
          }
          const rgba = /rgba?\([^)]*?,\s*([\d.]+)\s*\)$/.exec(color)
          return rgba ? Number(rgba[1]) : color === 'transparent' ? 0 : 1
        }
        const surfaceEl = [...document.querySelectorAll('[data-aero-openui="surface"]')].at(-1) as HTMLElement
        const rows = [...surfaceEl.querySelectorAll('.openui-option-card')] as HTMLElement[]
        const read = (row: HTMLElement | undefined) => {
          const label = row?.querySelector('.openui-option-card__title, .openui-option-cards-title') as HTMLElement | null
          if (!label) {
            return null
          }
          const style = getComputedStyle(label)
          return { weight: style.fontWeight, inkAlpha: alpha(style.color), color: style.color }
        }
        return {
          selected: read(rows.find(row => row.classList.contains('openui-option-card--selected'))),
          unselected: read(rows.find(row => !row.classList.contains('openui-option-card--selected')))
        }
      })
      expect(inks.selected, 'the chosen label was measured').not.toBeNull()
      expect(inks.unselected, 'an unchosen label was measured').not.toBeNull()
      expect(
        Number(inks.selected!.weight),
        'the chosen label is heavier than an unchosen one'
      ).toBeGreaterThan(Number(inks.unselected!.weight))
      expect(inks.selected!.inkAlpha, 'the chosen label is in full ink').toBe(1)
      expect(inks.unselected!.inkAlpha, 'an unchosen label is quieter than full ink').toBeLessThan(1)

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
      console.log(line)
      writeFileSync(join(out, 'openui-geometry.txt'), `${line}\n`)

      // The action row follows the card in the flow; it must not sit on top of it.
      expect(gap, 'the action row starts at or below the card, never on top of it').toBeGreaterThanOrEqual(0)
      expect(boxes.selected, 'the selected option was measured').not.toBeNull()
      expect(alphaOf(boxes.selected!.background), 'C draws no fill on the chosen row').toBe(0)

      const desktopPaint = await measurePaint()
      record('desktop', desktopPaint)
      // C marks a pick with weight and ink, never with a fill: nothing inside the card
      // may paint one, selected or not.
      expect(desktopPaint.painted, 'C paints no fill inside the card, desktop').toHaveLength(0)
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
        'the phone layout paints no fill either'
      ).toHaveLength(0)

      await page.locator('[data-aero-openui="surface"] .openui-option-card').last().click()
      await expect(
        page.locator('[data-aero-openui="surface"] .openui-option-card--selected').last(),
        'the phone layout keeps the selected state'
      ).toBeVisible({ timeout: 60_000 })

      // C has no fill to wait for: the row that just became chosen settles on its
      // weight and its full ink, and the one it replaced settles back to lighter, quieter ink.
      await expect
        .poll(
          async () =>
            page.evaluate(() => {
              const surfaceEl = [...document.querySelectorAll('[data-aero-openui="surface"]')].at(-1) as
                | HTMLElement
                | undefined
              const picked = surfaceEl?.querySelector('.openui-option-card--selected') as HTMLElement | null
              const label = picked?.querySelector('.openui-option-card__title, .openui-option-cards-title') as HTMLElement | null
              return label ? getComputedStyle(label).fontWeight : ''
            }),
          { message: 'the phone pick settles on the chosen weight', timeout: 15_000 }
        )
        .toBe('600')

      const phonePaint = await measurePaint()
      record('phone-after-click', phonePaint)
      expect(phonePaint.painted, 'a pick paints no fill on a phone either').toHaveLength(0)
      expect(phonePaint.chain[0]!.bgAlpha, 'the action row paints no background, phone').toBe(0)

      await page.screenshot({ path: join(out, 'openui-phone-selected.png'), fullPage: true })
    } finally {
      await context.close()
    }
  })
})

/**
 * Two looks, photographed side by side so the owner can pick one:
 *
 *  - 'library': OpenUI's own selected style. No token override at all, so the
 *    library's accent and its 1px interactive border are what a pick looks like.
 *  - 'monochrome': the same geometry and the same radius, but the border goes
 *    transparent and the fill comes from the surface's own token.
 *
 * The switch is `hermes.aero.openui.style` (src/openui/openui-surface.tsx);
 * 'library' simply skips the override stylesheet, so the two differ in colour
 * and border only. Nothing here asserts which one is right: the owner picks.
 */

const VARIANTS: Array<{ style: 'monochrome'; label: string }> = [
  { style: 'monochrome', label: 'C: weight and ink' }
]

const SHOTS: Array<{ skin: string; viewport: 'desktop' | 'phone' }> = [
  { skin: 'nous', viewport: 'desktop' },
  { skin: 'paper', viewport: 'desktop' },
  { skin: 'paper', viewport: 'phone' }
]

const STYLE_KEY = 'hermes.aero.openui.style'

test('the two selected-marker looks, in every skin the owner asked for', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('aero-openui-variants', async (sandbox, provider, browser) => {
    provider.script(MARKER, [{ text: ['Ini kartunya.', `\n${DIRECTIVE}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })
    const table: string[] = []

    for (const variant of VARIANTS) {
      // One app launch for the three skins. A context per skin meant three Chromium
      // launches and three Webapp boots for pictures that differ only in tokens, and on
      // a loaded 4 vCPU runner those launches alone outlasted this test's budget. The
      // skin still comes from the gateway's own /skin command, and the viewport is
      // switched the way a person resizes the window.
      const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1440, height: 900 } })
      await context.addInitScript(
        ([key, value]) => window.localStorage.setItem(key!, value!),
        [STYLE_KEY, variant.style] as [string, string]
      )
      const page = await context.newPage()

      try {
        await page.goto(webappLaunchLink(sandbox))
        await expect(composer(page)).toBeVisible({ timeout: 120_000 })

        for (const shot of SHOTS) {
          // Per-phase clock. This test sits at its 900 s ceiling, and the only way to tell a
          // slow launch from a wait that never comes true is to print how long each phase took
          // and what it waited for. The lane log keeps these lines next to the failure.
          let phase = Date.now()
          const mark = (label: string) => {
            const now = Date.now()
            console.log(`AERO PHASE ${shot.skin}/${shot.viewport} ${label} ${now - phase}ms`)
            phase = now
          }

          await page.setViewportSize(
            shot.viewport === 'desktop' ? { width: 1440, height: 900 } : { width: 390, height: 844 }
          )
          mark('viewport')

          // The Webapp takes its skin from the gateway, so it is switched the way a
          // person switches it: the app's own /skin command.
          await send(page, `/skin ${shot.skin}`)
          mark('skin-command')
          await page.waitForTimeout(2000)
          mark('skin-wait')

          await send(page, `${MARKER} tampilkan kartu`)
          mark('marker-sent')

          const surface = page.locator('[data-aero-openui="surface"]').last()
          await expect(surface, `the surface rendered for ${variant.label}`).toBeVisible({ timeout: 120_000 })
          mark('surface-visible')

          const options = surface.locator('.openui-option-card')
          await expect(options.first(), `the options drew for ${variant.label}`).toBeVisible({ timeout: 120_000 })
          mark('options-visible')
          await expect(options, `one card per option for ${variant.label}`).toHaveCount(OPTIONS)
          mark('option-count')

          // The card re-renders when the pick lands, so the click is retried against a
          // freshly resolved row: a handle from a moment ago can already be gone.
          await expect
            .poll(
              async () => {
                // Scoped to this shot's surface: the transcript keeps the cards of the
                // earlier skins, and the first row in the document belongs to one of them.
                const row = surface.locator('.openui-option-card').first()
                await row.click({ timeout: 15_000 }).catch(() => {})
                return surface.locator('.openui-option-card--selected').count()
              },
              { message: `the pick registered for ${variant.label}`, timeout: 60_000 }
            )
            .toBeGreaterThan(0)
          mark('pick-registered')

          const picked = surface.locator('.openui-option-card--selected').last()
          await expect(picked).toBeVisible({ timeout: 30_000 })
          mark('picked-visible')

          // C marks a pick with weight and ink, so what settles is the label's weight:
          // there is no fill to wait for.
          await expect
            .poll(
              // The same live read as above, and the reason this test failed 2 runs out of 4:
              // `picked.evaluate` resolves the card, the card re-renders, and the style is read
              // from a detached node, which reports an empty weight rather than 600.
              async () =>
                page.evaluate(() => {
                  const surfaceEl = [...document.querySelectorAll('[data-aero-openui="surface"]')].at(-1)
                  const label = surfaceEl?.querySelector('.openui-option-card--selected .openui-option-card__title, .openui-option-card--selected .openui-option-cards-title')

                  return label instanceof HTMLElement && label.isConnected ? getComputedStyle(label).fontWeight : null
                }),
              { message: `the chosen weight settles for ${variant.label} in ${shot.skin}`, timeout: 15_000 }
            )
            .toBe('600')
          mark('weight-settled')

          const measure = () =>
            page.evaluate(() => {
            const surfaceEl = [...document.querySelectorAll('[data-aero-openui="surface"]')].at(-1) as
              | HTMLElement
              | undefined
            const selected = surfaceEl?.querySelector('.openui-option-card--selected') as HTMLElement | null
            const unselected = surfaceEl
              ? ([...surfaceEl.querySelectorAll('.openui-option-card')].find(
                  el => !el.classList.contains('openui-option-card--selected')
                ) as HTMLElement | undefined)
              : undefined
            if (!surfaceEl || !selected || !unselected) {
              // The transcript can re-render between the click and this read; the caller retries.
              return null
            }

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
            const over = (
              fg: { r: number; g: number; b: number; a: number },
              bg: { r: number; g: number; b: number }
            ) => ({
              r: fg.r * fg.a + bg.r * (1 - fg.a),
              g: fg.g * fg.a + bg.g * (1 - fg.a),
              b: fg.b * fg.a + bg.b * (1 - fg.a)
            })
            const luminance = ({ r, g, b }: { r: number; g: number; b: number }) => {
              const channel = (value: number) => {
                const c = value / 255
                return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
              }
              return 0.2126 * channel(r) + 0.7152 * channel(g) + 0.0722 * channel(b)
            }

            let backdropEl: HTMLElement | null = surfaceEl
            while (backdropEl && toRgba(getComputedStyle(backdropEl).backgroundColor).a < 0.9) {
              backdropEl = backdropEl.parentElement
            }
            const backdrop = backdropEl
              ? toRgba(getComputedStyle(backdropEl).backgroundColor)
              : { r: 0, g: 0, b: 0, a: 1 }
            const backdropRgb = { r: backdrop.r, g: backdrop.g, b: backdrop.b }

            const surfaceRgb = over(toRgba(getComputedStyle(surfaceEl).backgroundColor), backdropRgb)
            const selectedRgb = over(toRgba(getComputedStyle(selected).backgroundColor), surfaceRgb)
            const unselectedRgb = over(toRgba(getComputedStyle(unselected).backgroundColor), surfaceRgb)
            const selectedStyle = getComputedStyle(selected)
            const rgb = (c: { r: number; g: number; b: number }) =>
              `rgb(${Math.round(c.r)}, ${Math.round(c.g)}, ${Math.round(c.b)})`
            const contrast = (a: number, b: number) =>
              Number(((Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05)).toFixed(3))

            const titleOf = (el: HTMLElement) => el.querySelector('.openui-option-card__title, .openui-option-cards-title') as HTMLElement | null
            const shapeOf = (el: HTMLElement | null) => {
              if (!el) {
                return null
              }
              const style = getComputedStyle(el)
              return {
                weight: style.fontWeight,
                ink: style.color,
                width: Math.round(el.getBoundingClientRect().width)
              }
            }
            const ariaOf = (el: HTMLElement) => ({
              role: el.getAttribute('role'),
              ariaChecked: el.getAttribute('aria-checked'),
              ariaSelected: el.getAttribute('aria-selected')
            })

            return {
              selectedText: shapeOf(titleOf(selected)),
              unselectedText: shapeOf(titleOf(unselected)),
              ariaSelected: ariaOf(selected),
              ariaUnselected: ariaOf(unselected),
              surface: rgb(surfaceRgb),
              selected: rgb(selectedRgb),
              unselected: rgb(unselectedRgb),
              selectedBgRaw: selectedStyle.backgroundColor,
              borderWidth: selectedStyle.borderTopWidth,
              borderColor: selectedStyle.borderTopColor,
              borderStyle: selectedStyle.borderTopStyle,
              radius: selectedStyle.borderTopLeftRadius,
              selectedHeight: Math.round(selected.getBoundingClientRect().height),
              unselectedHeight: Math.round(unselected.getBoundingClientRect().height),
              contrastSelectedVsUnselected: contrast(luminance(selectedRgb), luminance(unselectedRgb))
            }
          })

          // The transcript re-renders while the answer streams and again when the skin
          // changes, and a re-render detaches the cards this reads: `measure()` answers null
          // for that frame. Twenty 250 ms retries measured whichever DOM happened to be
          // mounted at the moment, so a card caught mid-re-render failed the whole spec on a
          // build that was fine. Poll until two consecutive readings agree and keep that
          // one: only a card that has stopped moving has numbers worth recording.
          // Every read below is raced against a clock. `measure()` runs inside the page, and a
          // renderer busy re-rendering an answer can leave an `evaluate` unresolved for minutes: the
          // loop's own deadline only helps if each iteration can come back. Run 50910587780 hung
          // here, after `weight-settled` and before `measured`, and spent the rest of the 900 s
          // budget inside one of these awaits without printing which one.
          const withDeadline = async <T>(work: Promise<T>, ms: number, label: string): Promise<T | null> => {
            const started = Date.now()
            const raced = await Promise.race([
              work.then(value => ({ value })),
              new Promise<null>(resolve => setTimeout(() => resolve(null), ms))
            ])

            if (raced === null) {
              console.log(`AERO SETTLE ${shot.skin}/${shot.viewport} ${label} timed out after ${Date.now() - started}ms`)

              return null
            }

            return raced.value
          }

          const settleDeadline = Date.now() + 20_000
          let numbers: Awaited<ReturnType<typeof measure>> = null
          let previousReading: string | null = null
          let scrolled = false
          let attempt = 0
          while (Date.now() < settleDeadline) {
            attempt += 1
            if (!scrolled) {
              await withDeadline(picked.scrollIntoViewIfNeeded().catch(() => undefined), 5_000, 'scroll')
              scrolled = true
            }
            const reading = await withDeadline(measure(), 5_000, `measure#${attempt}`)
            // Printed on every pass: a run that dies here has to say what it saw, not only that it
            // ran out of time.
            console.log(
              `AERO SETTLE ${shot.skin}/${shot.viewport} #${attempt} reading=${reading ? JSON.stringify(reading).slice(0, 120) : 'null'}`
            )
            if (reading) {
              const stamp = JSON.stringify(reading)
              if (stamp === previousReading) {
                numbers = reading
                break
              }
              previousReading = stamp
            } else {
              previousReading = null
              // A card that is gone was probably scrolled away with it.
              scrolled = false
            }
            await page.waitForTimeout(250)
          }
          mark('measured')
          if (!numbers) {
            throw new Error(`the surface never settled to a measurable card for ${variant.label} in ${shot.skin}`)
          }

          const row = `${variant.style}\t${shot.skin}\t${shot.viewport}\t${JSON.stringify(numbers)}`
          table.push(row)
          writeFileSync(join(out, 'openui-variants.txt'), `${table.join('\n')}\n`)
          console.log(`openui variant ${variant.style} ${shot.skin} ${shot.viewport}: ${JSON.stringify(numbers)}`)

          await page.screenshot({
            path: join(out, `openui-${variant.style}-${shot.skin}-${shot.viewport}-selected.png`),
            fullPage: true,
            // A full-page capture waits for the page to stop moving, and an answer that is still
            // streaming keeps it moving. Freeze animations for the frame instead of waiting.
            animations: 'disabled',
            timeout: 30_000
          })
          mark('screenshot')

          // The one rule both looks keep: the row never drops below the 44px floor.
          expect(numbers.selectedHeight, `the row keeps the 44px floor in ${variant.label}`).toBeGreaterThanOrEqual(44)
        }
      } finally {
        await context.close()
      }
    }
  })
})
