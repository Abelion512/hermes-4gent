/**
 * Visual evidence for the native product row WITH photos, on the Paper theme.
 *
 * Same lane as product-row-visual.spec.ts (which deliberately leaves photos
 * out), plus the combined PR #25 + PR #9 look: the mock provider answers with
 * a ```listing fence whose products carry https image URLs, page.route serves
 * deterministic local PNGs for them, and the window boots with the Paper Gray
 * skin so the screenshots show the agreed dim palette, not the old near-white.
 *
 * Covers what the no-photo spec cannot: card photo and photo fallback, the
 * detail dialog's image-left/details-right layout with thumbnail switching,
 * the lightbox (open from card photo and from the dialog's main image, arrow
 * paging, Escape layering), horizontal swipe reachability of the last card at
 * narrow width, and a visible, unclipped keyboard focus ring.
 */

import { type MockBackendFixture, setupMockBackend, waitForAppReady } from './fixtures'
import { expect, test } from './test'

// Deterministic 320x240 PNGs (neutral gray laptop silhouette on a shelf,
// distinct shade per image so thumbnail switching stays visible), generated offline.
const PNGS: Record<string, string> = {
  "a1.jpg": "iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAADKklEQVR4nO3bwW0DIQBFwThy3RwocStKDUscsS/MVMDl6dtoeV3X9QU0fe8+ALBOwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCHvvPsDTjTF2H+F0c87dR3guCwxhAoYwAUOYgCFMwBDmFvo2l6J/yrX/LRYYwizwIkPxcX7aLLDAEGaBf8VofISfM8ssMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChrD37gO0jTF2H4GjWWAIs8CL5py7jwAWGMos8G3+9/IcFhjCBAxhAoYwAUOYgCHsdV3X7jMAiywwhAkYwgQMYQKGMAFDmIAhTMAQdtxrJG+J/r2jnmpbYAgTMIQJGMIEDGEChjABQ5iAIcx7YAizwBB23JdYuxz4BdhRX0TtYoEhTMAQJmAIcwsNYRYYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUPYDwF/IkEIvvb4AAAAAElFTkSuQmCC",
  "a2.jpg": "iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAADKklEQVR4nO3b0W0DIQAFwThygZRKGVdWajjiiNswUwE/q2ej43Vd1xfQ9L37AMA6AUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIey9+wBPN+fcfYTTjTF2H+G5LDCECRjCBAxhAoYwAUOYW+jbXIr+Kdf+t1hgCLPAiwzFx/lps8ACQ5gF/hWj8RF+ziyzwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMLeuw/QNufcfQSOZoEhzAIvGmPsPgJYYCizwLf538tzWGAIEzCECRjCBAxhAoaw13Vdu88ALLLAECZgCBMwhAkYwgQMYQKGMAFD2HGvkbwl+veOeqptgSFMwBAmYAgTMIQJGMIEDGEChjDvgSHMAkPYcV9i7XLgF2BHfRG1iwWGMAFDmIAhzC00hFlgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhP9KNIl+UXHSqAAAAAElFTkSuQmCC",
  "a3.jpg": "iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAADKklEQVR4nO3b0W0DIQAFwThyyZRBiVdMajjiiNswUwE/q2ej43Vd1xfQ9L37AMA6AUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIey9+wBPN8bYfYTTzTl3H+G5LDCECRjCBAxhAoYwAUOYW+jbXIr+Kdf+t1hgCLPAiwzFx/lps8ACQ5gF/hWj8RF+ziyzwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMLeuw/QNsbYfQSOZoEhzAIvmnPuPgJYYCizwLf538tzWGAIEzCECRjCBAxhAoaw13Vdu88ALLLAECZgCBMwhAkYwgQMYQKGMAFD2HGvkbwl+veOeqptgSFMwBAmYAgTMIQJGMIEDGEChjDvgSHMAkPYcV9i7XLgF2BHfRG1iwWGMAFDmIAhzC00hFlgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhPzIZIpsqQQYOAAAAAElFTkSuQmCC",
  "b1.jpg": "iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAADKklEQVR4nO3b0W0DIQAFwThyi1RJLddTajjiiNswUwE/q2ej43Vd1xfQ9L37AMA6AUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIey9+wBPN+fcfYTTjTF2H+G5LDCECRjCBAxhAoYwAUOYW+jbXIr+Kdf+t1hgCLPAiwzFx/lps8ACQ5gF/hWj8RF+ziyzwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMLeuw/QNufcfQSOZoEhzAIvGmPsPgJYYCizwLf538tzWGAIEzCECRjCBAxhAoaw13Vdu88ALLLAECZgCBMwhAkYwgQMYQKGMAFD2HGvkbwl+veOeqptgSFMwBAmYAgTMIQJGMIEDGEChjDvgSHMAkPYcV9i7XLgF2BHfRG1iwWGMAFDmIAhzC00hFlgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhAoYwAUOYgCFMwBAmYAgTMIQJGMIEDGEChjABQ5iAIUzAECZgCBMwhAkYwgQMYQKGMAFDmIAhTMAQJmAIEzCECRjCBAxhP+raIowcBQxoAAAAAElFTkSuQmCC"
}

const PRODUCTS = [
  {
    catches: ['Soldered RAM'],
    facts: ['16 GB RAM', 'OLED'],
    images: ['https://img.example/a1.jpg', 'https://img.example/a2.jpg', 'https://img.example/a3.jpg'],
    kind: 'product',
    links: [{ label: 'Tokopedia', url: 'https://shop.example/a' }],
    note: 'Light and quiet.',
    price: 'Rp 15.000.000',
    pros: ['Long battery', 'Bright screen'],
    title: 'Laptop A'
  },
  {
    facts: ['14 inch'],
    images: ['https://img.example/b1.jpg'],
    kind: 'product',
    links: [{ label: 'Shop', url: 'https://shop.example/b' }],
    note: 'Second note.',
    price: 'Rp 9.000.000',
    pros: ['Cheap'],
    title: 'Laptop B'
  },
  { kind: 'product', price: 'Rp 12.000.000', title: 'Laptop C' }
]

const REPLY = ['Here are three options.', '', '```listing', JSON.stringify(PRODUCTS), '```'].join('\n')

// Long-detail variant for the scroll probe: enough pros/facts/note text to
// overflow the dialog body by far more than one viewport fraction.
const LONG_PRODUCTS = [
  {
    ...PRODUCTS[0],
    catches: ['Soldered RAM', 'No SD slot', 'Fan whine', 'Webcam 720p'],
    facts: ['16 GB RAM', 'OLED', '1 TB SSD', 'Wi-Fi 7', 'Backlit keys', '2 year warranty', 'USB4', '99 Wh battery'],
    note: 'Light and quiet. '.repeat(12).trim(),
    pros: ['Long battery', 'Bright screen', 'Great keyboard', 'Silent fans', 'Fast wake', 'Solid hinge', 'Accurate color', 'Cool chassis', 'Quick charge', 'Low weight', 'Wide trackpad', 'Loud speakers']
  },
  PRODUCTS[1],
  PRODUCTS[2]
]
const LONG_REPLY = ['Here are three options.', '', '```listing', JSON.stringify(LONG_PRODUCTS), '```'].join('\n')

let fixture: MockBackendFixture | null = null

test.beforeAll(async () => {
  fixture = await setupMockBackend({ mockServer: { replyForPrompt: prompt => (prompt.includes('scroll depth') ? LONG_REPLY : REPLY) } })
  await waitForAppReady(fixture, 120_000)

  // Boot the renderer on the Paper Gray skin: the pick is read from the legacy
  // global slot on startup, so seed it once the origin exists and reload.
  await fixture.page.evaluate(() => window.localStorage.setItem('hermes-desktop-theme-v2', 'paper'))
  await fixture.page.reload()
  await waitForAppReady(fixture, 120_000)

  // Deterministic photos: the renderer only loads https images and the mock
  // backend has no network, so serve the fixtures for img.example locally.
  await fixture.page.route('https://img.example/**', route => {
    const name = new URL(route.request().url()).pathname.split('/').pop() ?? ''
    const body = PNGS[name]

    if (body) {
      return route.fulfill({ body: Buffer.from(body, 'base64'), contentType: 'image/png' })
    }

    return route.fulfill({ status: 404, body: 'unknown fixture image' })
  })
})

test.afterAll(async () => {
  await fixture?.cleanup()
  fixture = null
})

async function setWindow(width: number, scheme: 'dark' | 'light'): Promise<void> {
  await fixture!.app.evaluate(({ BrowserWindow, nativeTheme }, args) => {
    nativeTheme.themeSource = args.scheme

    for (const win of BrowserWindow.getAllWindows()) {
      win.unmaximize()
      win.setBounds({ x: 0, y: 0, width: args.width, height: 900 })
    }
  }, { scheme, width })
  await fixture!.page.emulateMedia({ colorScheme: scheme })
  await fixture!.page.waitForTimeout(500)
}

async function capture(name: string): Promise<void> {
  const file = test.info().outputPath(`${name}.png`)

  await fixture!.page.screenshot({ path: file })
  await test.info().attach(name, { contentType: 'image/png', path: file })
}

test('product row with photos: card, detail, lightbox, swipe and focus on the Paper theme', async () => {
  test.setTimeout(300_000)

  const page = fixture!.page
  const composer = page.locator('[contenteditable="true"]').first()

  await composer.click()
  await composer.type('compare three laptops')
  await page.keyboard.press('Enter')

  const row = page.locator('[data-slot="aui_product-row"]')
  const cards = page.locator('[data-slot="aui_product-card"]')

  await expect(cards).toHaveCount(3, { timeout: 60_000 })

  // Photos actually rendered (not the broken-image fallback): 2 cards carry
  // photos and every loaded img has natural pixels.
  await expect(cards.locator('img')).toHaveCount(2)

  const natural = await cards.locator('img').first().evaluate((el: HTMLImageElement) => el.naturalWidth)

  expect(natural, 'card photo fell back to a broken image').toBeGreaterThan(0)

  const detail = page.getByRole('dialog').filter({ hasText: 'Soldered RAM' })
  const lightbox = page.locator('[data-variant="media-lightbox"]')

  for (const [label, width] of [['desktop', 1400], ['narrow', 480]] as const) {
    for (const scheme of ['light', 'dark'] as const) {
      await setWindow(width, scheme)

      const tag = `${label}-${scheme}`

      await expect(cards).toHaveCount(3)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

      expect(overflow, `${tag}: page overflows horizontally`).toBeLessThanOrEqual(1)

      // Row width: on desktop the cards flex to fill the chat width.
      if (label === 'desktop') {
        const [rowWidth, cardRight] = await page.evaluate(() => {
          const r = document.querySelector('[data-slot="aui_product-row"]')!.getBoundingClientRect()
          const cs = document.querySelectorAll('[data-slot="aui_product-card"]')
          const last = cs[cs.length - 1].getBoundingClientRect()

          return [r.width, last.right - r.left]
        })

        expect(cardRight / rowWidth, 'desktop row leaves most of the chat width empty').toBeGreaterThan(0.85)
      }

      await capture(`row-photo-${tag}`)

      // Detail dialog: image left, details right, thumbnails switch the main photo.
      await page.getByText('Laptop A', { exact: true }).first().click()
      await expect(detail).toBeVisible()

      const mainButton = detail.locator('button[class*="aspect-square"]').first()
      const thumbs = detail.locator('button[aria-pressed]')

      if (label === 'desktop') {
        await expect(thumbs).toHaveCount(3)
        await thumbs.nth(1).click()
        await expect(mainButton.locator('img')).toHaveAttribute('src', /a2\.jpg$/)
        // Price sits on the title row, right-aligned, not floating mid-dialog.
        const [priceRight, dialogRight] = await page.evaluate(() => {
          const dlg = document.querySelector('[role="dialog"]')!.getBoundingClientRect()
          const price = Array.from(document.querySelectorAll('[role="dialog"] span'))
            .find(el => el.textContent?.trim() === 'Rp 15.000.000')!.getBoundingClientRect()

          return [price.right, dlg.right]
        })

        expect(dialogRight - priceRight, 'detail price floats mid-dialog').toBeLessThan(96)

        // The store chip is a plain-text reference: its computed color IS the
        // resolved --ui-text-secondary in this context, never the primary
        // blue of the unlayered .ref fallback (inline --ref-color override).
        const chipColors = await detail.getByRole('link', { name: 'Tokopedia' }).evaluate(el => {
          const probe = document.createElement('span')
          probe.style.color = 'var(--ui-text-secondary)'
          el.parentElement!.appendChild(probe)
          const secondary = getComputedStyle(probe).color
          probe.remove()

          return { chip: getComputedStyle(el).color, secondary }
        })

        expect(chipColors.chip, 'store chip uses the primary .ref blue').toBe(chipColors.secondary)
      }

      await capture(`detail-photo-${tag}`)

      // Lightbox from the dialog main image; arrow paging; Escape closes only the lightbox.
      if (label === 'desktop') {
        await mainButton.click()
        await expect(lightbox).toBeVisible()
        await expect(lightbox.locator('img')).toHaveAttribute('src', /a2\.jpg$/)
        await page.keyboard.press('ArrowRight')
        await expect(lightbox.locator('img')).toHaveAttribute('src', /a3\.jpg$/)
        await page.keyboard.press('Escape')
        await expect(lightbox).toBeHidden()
        await expect(detail).toBeVisible()
      }

      await page.keyboard.press('Escape')
      await expect(detail).toBeHidden()
    }
  }

  // Photo click on the card opens the lightbox directly, not the detail dialog.
  await setWindow(1400, 'light')
  await cards.first().locator('img').click()
  await expect(lightbox).toBeVisible()
  await expect(page.getByRole('dialog').filter({ hasText: 'Soldered RAM' })).toBeHidden()
  await capture('lightbox-from-card')
  await page.keyboard.press('Escape')
  await expect(lightbox).toBeHidden()

  // Narrow swipe reachability: the third card scrolls fully into view and the
  // fade hint disappears at the end of the row.
  await setWindow(480, 'light')

  // Physical horizontal pan: a real trackpad/wheel deltaX over the row moves
  // it (the snap container must not swallow pan gestures).
  const rowBox = await row.boundingBox()

  await page.mouse.move(rowBox!.x + rowBox!.width / 2, rowBox!.y + rowBox!.height / 2)

  const panStart = await page.evaluate(
    () => (document.querySelector('[data-slot="aui_product-row"]') as HTMLElement).scrollLeft
  )

  await page.mouse.wheel(480, 0)
  await expect
    .poll(
      async () =>
        page.evaluate(() => (document.querySelector('[data-slot="aui_product-row"]') as HTMLElement).scrollLeft),
      { timeout: 5000 }
    )
    .toBeGreaterThan(panStart + 40)

  const scroll = await page.evaluate(() => {
    const r = document.querySelector('[data-slot="aui_product-row"]') as HTMLElement
    const before = r.scrollWidth - r.clientWidth

    r.scrollTo({ left: r.scrollWidth })
    const cs = document.querySelectorAll('[data-slot="aui_product-card"]')
    const last = cs[cs.length - 1].getBoundingClientRect()
    const rr = r.getBoundingClientRect()

    return { before, lastFullyVisible: last.right <= rr.right + 1, maskAtEnd: getComputedStyle(r).maskImage }
  })

  expect(scroll.before, 'narrow row is not horizontally scrollable').toBeGreaterThan(40)
  expect(scroll.lastFullyVisible, 'third card not reachable by swiping').toBe(true)
  await page.waitForTimeout(300)
  await capture('row-photo-narrow-scrolled')

  // Keyboard focus reveal: walk Tab (bounded) until a card button gets a
  // real keyboard :focus-visible ring. The global tab chain is app-shaped
  // (composer, sidebar, header) and the app may move focus outside the row
  // before this section, so the spec does not assume focus starts on the
  // lightbox opener; it walks until the row is reached, then asserts the
  // component reveals the focused card fully into view. The pre-Tab probe and
  // the walk length are logged so a failure shows the observed focus path.
  const sampleFocus = () =>
    page.evaluate(() => {
      const ae = document.activeElement as HTMLElement | null
      const scroller = document.querySelector('[data-slot="aui_product-row"]') as HTMLElement
      const btn = document.querySelector('[data-slot="aui_product-card"] button:focus-visible') as HTMLElement | null
      const cs = btn ? getComputedStyle(btn) : null
      const r = btn ? btn.getBoundingClientRect() : null
      const rowRect = scroller.getBoundingClientRect()

      return {
        active: ae ? `${ae.tagName}.${ae.getAttribute('aria-label') ?? ae.textContent?.slice(0, 30)}` : 'none',
        ring: btn && r && cs
          ? { boxShadow: cs.boxShadow, outline: cs.outlineStyle, left: r.left, right: r.right, rowLeft: rowRect.left, rowRight: rowRect.right }
          : null,
        scrollLeft: scroller.scrollLeft
      }
    })

  type FocusSample = Awaited<ReturnType<typeof sampleFocus>>

  const preTab = await sampleFocus()

  // Walk Tab (bounded) until the FIRST card's control has a real keyboard
  // :focus-visible ring. Card A's controls are the row's first in tab order,
  // so reaching one proves real keyboard row entry at the end-scrolled state.
  // Every Tab's target is logged: an app-level focus steal (e.g. the composer
  // regaining focus after the mock stream settles) shows up in the path
  // instead of being absorbed by the walk.
  const path: string[] = []
  let last: FocusSample = preTab
  let entered = false

  for (let i = 0; i < 25 && !entered; i++) {
    await page.keyboard.press('Tab')
    last = await sampleFocus()
    path.push(last.active)
    entered = await page.evaluate(() => {
      const firstCard = document.querySelector('[data-slot="aui_product-card"]')
      return !!firstCard?.querySelector('button:focus-visible')
    })
  }

  console.log('focus-walk', JSON.stringify({ preTab: preTab.active, tabs: path.length, entered, path }))
  expect(entered, `row not keyboard-reachable within ${path.length} Tab(s) (pre-tab focus: ${preTab.active}): ${JSON.stringify(path)}`).toBe(true)

  // Card A's control has the keyboard ring while the row is at the
  // end-scrolled state; the component must scroll it fully back into view.
  let revealed = false
  for (let i = 0; i < 5 && !revealed; i++) {
    last = await sampleFocus()
    revealed = !!last.ring && last.ring.left >= last.ring.rowLeft && last.ring.right <= last.ring.rowRight + 1
    if (!revealed) {
      await page.waitForTimeout(200)
    }
  }

  console.log('focus-sample', JSON.stringify(last))
  expect(revealed, `focused card A control not revealed at end-scrolled state: ${JSON.stringify(last)}`).toBe(true)

  const ring = last.ring!

  expect(ring.boxShadow === 'none' && ring.outline === 'none', 'focus ring not visible').toBe(false)
  await capture('row-photo-focus')

  // Walk every remaining card control (A body, B photo, B body, C body): each
  // must keep a visible ring fully inside the row while focused. Focus leaving
  // the row mid-walk (an app-level steal) fails here with the observed target.
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab')
    let sample = await sampleFocus()

    // Short settle poll: the reveal scroll + snap re-assert must land before
    // the geometry is judged.
    for (let j = 0; j < 3 && (!sample.ring || sample.ring.left < sample.ring.rowLeft || sample.ring.right > sample.ring.rowRight + 1); j++) {
      await page.waitForTimeout(150)
      sample = await sampleFocus()
    }

    expect(sample.ring, `card control ${i + 2} not keyboard-focused (active: ${sample.active})`).not.toBeNull()
    expect(
      sample.ring!.left >= sample.ring!.rowLeft && sample.ring!.right <= sample.ring!.rowRight + 1,
      `card control ${i + 2} clipped while focused: ${JSON.stringify(sample)}`
    ).toBe(true)
    expect(
      sample.ring!.boxShadow === 'none' && sample.ring!.outline === 'none',
      `card control ${i + 2} focus ring not visible`
    ).toBe(false)
  }
})

test('detail dialog scroll: wheel and each key move the actual popup scroller, focus and chat stay put', async (
  {},
  testInfo
) => {
  test.setTimeout(180_000)

  const page = fixture!.page

  await setWindow(480, 'dark')

  const composer = page.locator('[contenteditable="true"]').first()

  await composer.click()
  await composer.type('scroll depth please')
  await page.keyboard.press('Enter')

  const cards = page.locator('[data-slot="aui_product-card"]')

  await expect(cards).toHaveCount(6, { timeout: 60_000 })

  const detail = page.getByRole('dialog').filter({ hasText: 'Soldered RAM' })

  // Mirrors OVERLAY_SURFACE in apps/desktop/src/lib/keybinds/combo.ts: any
  // open portal overlay (dialog, alertdialog, menu, listbox, popper, full
  // overlay view). The modal-closed half of this test asserts it clears.
  const overlaySelector =
    '[role="dialog"],[role="alertdialog"],[role="menu"],[role="listbox"],[data-radix-popper-content-wrapper],[data-overlay-surface]'

  const threadViewport = page.locator('[data-slot="aui_thread-viewport"]').first()

  // Conversation position before the dialog opens: nothing the popup does may
  // move it (measured on the thread's own scroll container, not document.body).
  const threadBefore = await threadViewport.evaluate(el => el.scrollTop)

  await page.getByText('Laptop A', { exact: true }).last().click()
  await expect(detail).toBeVisible()

  const readState = () =>
    detail.evaluate((root, overlaySel) => {
      const els = [root, ...Array.from(root.querySelectorAll('*'))]
      const sc = els.find(el => {
        const cs = getComputedStyle(el)

        return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1
      }) ?? null

      const thread = document.querySelector('[data-slot="aui_thread-viewport"]')

      return {
        activeInDialog: document.activeElement ? root.contains(document.activeElement) : false,
        bodyScroll: (document.scrollingElement ?? document.documentElement).scrollTop,
        max: sc ? sc.scrollHeight - sc.clientHeight : -1,
        overlayOpen: Boolean(document.querySelector(overlaySel)),
        st: sc ? sc.scrollTop : -1,
        threadScroll: thread ? thread.scrollTop : -1
      }
    }, overlaySelector)

  const reset = (to: number) =>
    detail.evaluate((root, pos) => {
      const els = [root, ...Array.from(root.querySelectorAll('*'))]
      const sc = els.find(el => {
        const cs = getComputedStyle(el)

        return /(auto|scroll)/.test(cs.overflowY) && el.scrollHeight > el.clientHeight + 1
      }) ?? null

      if (sc) {
        sc.scrollTop = pos
      }
    }, to)

  const initial = await readState()

  console.log('[scroll] initial', JSON.stringify(initial))
  expect(initial.max, 'dialog content must overflow for this test to mean anything').toBeGreaterThan(150)
  expect(initial.overlayOpen, 'overlay predicate must see the open dialog').toBe(true)

  const expectChatUntouched = (after: { bodyScroll: number; threadScroll: number }, label: string) => {
    expect(after.threadScroll, `${label} must not move the conversation behind the modal`).toBe(threadBefore)
    expect(after.bodyScroll, `${label}: chat behind the modal must not scroll`).toBe(initial.bodyScroll)
  }

  // Wheel over the dialog: the popup scroller moves, the chat behind does not.
  await reset(0)
  await page.mouse.move(240, 450)
  await page.mouse.wheel(0, 300)
  await page.waitForTimeout(300)

  const afterWheel = await readState()

  console.log('[scroll] wheel', JSON.stringify(afterWheel))
  expect(afterWheel.st, 'wheel must scroll the popup scroller').toBeGreaterThan(0)
  expectChatUntouched(afterWheel, 'wheel')

  // Each downward key independently: reset to 0, press once, expect movement.
  for (const key of ['ArrowDown', 'PageDown'] as const) {
    await reset(0)
    await page.keyboard.press(key)
    await page.waitForTimeout(200)

    const after = await readState()

    console.log(`[scroll] ${key}`, JSON.stringify(after))
    expect(after.st, `${key} must scroll the popup scroller from 0`).toBeGreaterThan(0)
    expect(after.activeInDialog, `${key} must not move focus out of the dialog`).toBe(true)
    expectChatUntouched(after, key)
  }

  // Pixel proof: the popup sits visibly scrolled after PageDown.
  await page.screenshot({ path: testInfo.outputPath('popup-after-pagedown.png') })

  // End lands at the bottom.
  await reset(0)
  await page.keyboard.press('End')
  await page.waitForTimeout(200)

  const atEnd = await readState()

  console.log('[scroll] End', JSON.stringify(atEnd))
  expect(atEnd.st, 'End must reach the bottom of the popup scroller').toBe(atEnd.max)
  expectChatUntouched(atEnd, 'End')

  // Each upward key independently: reset to the bottom, press once, expect movement up.
  for (const key of ['ArrowUp', 'PageUp'] as const) {
    await reset(atEnd.max)
    await page.keyboard.press(key)
    await page.waitForTimeout(200)

    const after = await readState()

    console.log(`[scroll] ${key}`, JSON.stringify(after))
    expect(after.st, `${key} must scroll the popup scroller up from the bottom`).toBeLessThan(atEnd.max)
    expect(after.activeInDialog, `${key} must not move focus out of the dialog`).toBe(true)
    expectChatUntouched(after, key)
  }

  // Home returns to the top.
  await page.keyboard.press('Home')
  await page.waitForTimeout(200)

  const atHome = await readState()

  console.log('[scroll] Home', JSON.stringify(atHome))
  expect(atHome.st, 'Home must return the popup scroller to the top').toBe(0)

  await page.keyboard.press('Escape')
  await expect(detail).toBeHidden()

  // Modal closed: the overlay predicate must clear (the portal unmounts) and
  // PageUp/PageDown must page the conversation again - no dead keys on the
  // normal non-modal surface, and no global shortcut disabled.
  await expect
    .poll(() => page.evaluate(sel => Boolean(document.querySelector(sel)), overlaySelector), {
      timeout: 10_000
    })
    .toBe(false)

  // Focus outside any editable target so the global keybind owns the key, the
  // way it does for a keyboard user: Escape returns focus to the card button
  // that opened the dialog (Radix focus restore), which is not editable. A
  // physical click would also work, but the left window edge carries a resize
  // strip that intercepts pointer events at narrow widths.
  const ae = await page.evaluate(() => ({
    tag: document.activeElement?.tagName ?? 'none',
    editable:
      document.activeElement instanceof HTMLElement &&
      (document.activeElement.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))
  }))

  console.log('[thread] focus-after-escape', JSON.stringify(ae))
  expect(ae.editable, 'focus after Escape must sit outside editable targets for the keybind to own paging keys').toBe(
    false
  )

  // One exchange fits this window without overflow (measured: thread max 0 at
  // 480x900), so grow the conversation deterministically: a second long reply
  // makes the thread taller than the viewport and paging keys have travel. The
  // page is shared with the earlier tests in this file (beforeAll fixture), so
  // count cards relative to what is already on screen, never a magic total.
  const cardsBefore = await cards.count()

  await composer.click()
  await composer.type('scroll depth please')
  await page.keyboard.press('Enter')
  await expect(cards).toHaveCount(cardsBefore + 3, { timeout: 60_000 })
  await page.waitForTimeout(500)

  // Sending left focus in the composer (editable): move it onto the transcript
  // so the global keybind owns paging keys again. Pick the point in-page: the
  // first spot over the thread viewport whose top element is plain text or
  // padding (no button, link, field, card row, or the 6px window-resize strips
  // at the side edges), then click those exact pixels.
  const safePoint = await threadViewport.evaluate(el => {
    const r = el.getBoundingClientRect()

    for (const [fx, fy] of [
      [0.5, 0.12],
      [0.5, 0.45],
      [0.06, 0.5],
      [0.5, 0.7],
      [0.94, 0.3]
    ] as const) {
      const x = Math.round(r.left + r.width * fx)
      const y = Math.round(r.top + r.height * fy)
      const hit = document.elementFromPoint(x, y)

      if (
        hit &&
        el.contains(hit) &&
        !hit.closest('button,a,input,textarea,select,[contenteditable],[role="button"],[data-slot="aui_product-row"]')
      ) {
        return { tag: hit.tagName, x, y }
      }
    }

    return null
  })

  console.log('[thread] safe-point', JSON.stringify(safePoint))
  expect(safePoint, 'no non-interactive transcript point found over the thread viewport').not.toBeNull()
  await page.mouse.click(safePoint!.x, safePoint!.y)

  const ae2 = await page.evaluate(() => ({
    tag: document.activeElement?.tagName ?? 'none',
    editable:
      document.activeElement instanceof HTMLElement &&
      (document.activeElement.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName))
  }))

  console.log('[thread] focus-on-transcript', JSON.stringify(ae2))
  expect(ae2.editable, 'transcript click must land focus outside editable targets').toBe(false)

  const threadState = () =>
    threadViewport.evaluate(el => ({ max: el.scrollHeight - el.clientHeight, st: el.scrollTop }))

  const threadIdle = await threadState()

  console.log('[thread] idle', JSON.stringify(threadIdle))
  expect(threadIdle.max, 'conversation must overflow for paging keys to mean anything').toBeGreaterThan(150)

  // Sticky follow pins the thread at the bottom after the reply, so PageUp
  // first: PageDown below then has room to move.
  await page.keyboard.press('PageUp')
  await page.waitForTimeout(300)

  const afterPageUp = await threadState()

  console.log('[thread] PageUp', JSON.stringify(afterPageUp))
  expect(afterPageUp.st, 'PageUp must page the conversation up when no overlay is open').toBeLessThan(threadIdle.st)

  // Pixel proof: the conversation sits visibly paged up after PageUp.
  await page.screenshot({ path: testInfo.outputPath('thread-after-pageup.png') })

  await page.keyboard.press('PageDown')
  await page.waitForTimeout(300)

  const afterPageDown = await threadState()

  console.log('[thread] PageDown', JSON.stringify(afterPageDown))
  expect(afterPageDown.st, 'PageDown must page the conversation down when no overlay is open').toBeGreaterThan(
    afterPageUp.st
  )
})
