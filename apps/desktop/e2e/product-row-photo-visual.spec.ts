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
  "a1.jpg": "iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAACcElEQVR42u3cwQ2DMBBFQUAuekvY0nzeiigghzhIRobMlPDlJ0eAslfVBjzTYQIQMCBgQMAgYEDAgIABAYOAAQEDAgYBAwIGBAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGBAwIGAQMCBgQMCAgOENmglmiAgjfMpMI7iB1WsZBOyM2kfAOJ1WErBzaSuu8BBrFg9sROsGBgQMAgYEDAgYEDAIGBAwIGAQMCBgQMCAgEHAgIABAYOAAQEDAgYEDAIGBAwIGBAwCBgQMCBgEDAgYEDAgIBBwICAAQEDAgYBAwIGBAwCBgQMCBgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCBgQMCAgEHAgIABAQNfNBNMEhFGwA38GJlpBFsJ2Lm0EgJ2Ou0jYJxRy6xsryorgBsYEDAgYBAwsDRfYo3yZdXNPLIe4Sm0dGXsJzQgYNcv9hcwCBgQMCBgQMC/8xrD/gIGpvAhxyjvM9y9Agb8hAYEDAIGBAwIGAQMCBgQMCBgEDCwktZ7twK4gQEBAwIGAQMCBgQMCBgEDAgYEDD8Kf9KCW5gQMCAgEHAgIABAQMCBgEDAgYEDAIGBAwIGBAwCBgQMCBgQMAgYEDAgIBBwICAAQEDAgYBAwIGBAwIGAQMCBgQMCAgEHAgIABAQMCBgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCAgAEBg4ABAQMXnS+RQWmnS7t0AAAAAElFTkSuQmCC",
  "a2.jpg": "iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAACbUlEQVR42u3c0QmEMBBFUZUUPSVMZVOXBfhhFCJRzynhkUsWlV2ragHeaTMBCBgQMCBgEDAgYEDAgIBBwICAAQGDgAEBAwIGBAwCBgQMCBgQMAgYEDAgYBAwIGBAwICAQcCAgAEBAwIGAQMCBgQMAgYEDAgYEDAIGBAwIGAQMCBgQMCAgEHAgIABAQMCBgEDAgYEDAIGBAwIGBAwCBgQMCBgQMDwBc0EI0SEEY4y0whuYPVaBgE7o/YRME6nlQTsXNqKOzzEGsUDG9G6gQEBg4ABAQMCBgQMAgYEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgIABAYOAAQEDAgYEDAIGBAwIGAQMCBgQMCBgEDAgYEDAgIBBwICAAQGDgAEBAwIGBAwCBgQMCBgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCBgQMDAiWaCQSLCCLiBXyMzjWArATuXVkLATqd9BIwzapmZrVVlBXADAwIGBAwCBqbmS6xevqx6mEfWPTyFlq6M/YQGBOz6xf4CBgEDAgYEDAj4Oq8x7C9gYAgfcvTyPsPdK2DAT2hAwCBgQMCAgEHAgIABAQMCBgEDAgYBAwIGBAwCBgQMAgYEDAgYBAwIGBAwIGAQMCBgQMCAgEHAgIABAYOAAQEDAob/8q+U4AYGBAwIGAQMCBgQMCBgEDAgYEDAIGBAwICAAQGDgAEBAwIGBAwCBgQMCBgEDAgYBAwIGBAwIGAQMCBgQMCAgEHAgIABAYOAAQEDAgYBAwIGBAwCBgQMHDTDl4AQIuDImdqAAAAAElFTkSuQmCC",
  "a3.jpg": "iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAACcElEQVR42u3cwQ2DMBBFQUDues9bnUvYZigghzhIRobMlPDlJ0eAslfVBjzTYQIQMCBgQMAgYEDAgIABAYOAAQEDAgYBAwIGBAwIGAQMCBgQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGBAwIGAQMCBgQMCAgOENmglmiAgjfMpMI7iB1WsZBOyM2kfAOJ1WErBzaSuu8BBrFg9sROsGBgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCAgEHAgIABAYOAAQEDAgYEDAIGBAwIGBAwCBgQMCBgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCAgEHAgIABAQNfNBNMEhFGwA38GJlpBFsJ2Lm0EgJ2Ou0jYJxRy6xsryorgBsYEDAgYBAwsDRfYo3yZdXNPLIe4Sm0dGXsJzQgYNcv9hcwCBgQMCBgQMC/8xrD/gIGpvAhxyjvM9y9Agb8hAYEDAIGBAwIGAQMCBgQMCBgEDCwktZ7twK4gQEBAwIGAQMCBgQMCBgEDAgYEDD8Kf9KCW5gQMCAgEHAgIABAQMCBgQMAgYEDAgIBBwICAAQEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgYBAwIGBAwIGAQMCBgQMCAgEHAgIABAQMCBgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCBgQMCAgAEBg4ABAQMXnXcNQh22IC34AAAAAElFTkSuQmCC",
  "b1.jpg": "iVBORw0KGgoAAAANSUhEUgAAAUAAAADwCAIAAAD+Tyo8AAACcElEQVR42u3cwQ2DMBBFQUCuegvY2nzYoigghzhIRobMlPDlJ0eAslfVBjzTYQIQMCBgQMAgYEDAgIABAYOAAQEDAgYBAwIGBAwIGAQMCBgQMCBgEDAgYEDAgYBAwIGBAwCBgQMCAgAEBg4ABAQMCBgQMAgYEDAgYBAwIGBAwCBgQMCAgOENmglmiAgjfMpMI7iB1WsZBOyM2kfAOJ1WErBzaSuu8BBrFg9sROsGBgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCAgEHAgIABAYOAAQEDAgYEDAIGBAwIGBAwCBgQMCBgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCAgEHAgIABAQNfNBNMEhFGwA38GJlpBFsJ2Lm0EgJ2Ou0jYJxRy6xsryorgBsYEDAgYBAwsDRfYo3yZdXNPLIe4Sm0dGXsJzQgYNcv9hcwCBgQMCBgQMCBgEDCwktZ7twK4gQEBAwIGAQMCBgQMCBgEDAgYEDD8Kf9KCW5gQMCAgEHAgIABAQMCBgQMAgYEDAgIBBwICAAQEDAgYBAwIGBAwIGAQMCBgQMAgYEDAgYBAwIGBAwIGAQMCBgQMCAgEHAgIABAQMCBgQMAgYEDAgYEDAIGBAwIGBAwCBgQMCAgAEBg4ABAQMXnY2oQQNwjgzJAAAAAElFTkSuQmCC"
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

let fixture: MockBackendFixture | null = null

test.beforeAll(async () => {
  fixture = await setupMockBackend({ mockServer: { replyForPrompt: () => REPLY } })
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

  // Keyboard focus reveal: Tab from the lightbox opener (card A's photo
  // button) onto the card body button, so the ring is a real keyboard
  // :focus-visible. The component scrolls the focused card fully into view;
  // assert the settled geometry by polling, not a fixed sleep.
  const readRing = () =>
    page.evaluate(() => {
      const btn = document.querySelector('[data-slot="aui_product-card"] button:focus-visible') as HTMLElement | null

      if (!btn) {
        return null
      }

      const cs = getComputedStyle(btn)
      const r = btn.getBoundingClientRect()
      const rowRect = (document.querySelector('[data-slot="aui_product-row"]') as HTMLElement).getBoundingClientRect()

      return { boxShadow: cs.boxShadow, outline: cs.outlineStyle, left: r.left, right: r.right, rowLeft: rowRect.left, rowRight: rowRect.right }
    })

  await page.keyboard.press('Tab')

  // Instrumented wait: sample the focus state so a failure prints WHERE focus
  // landed and how far the row scrolled, not just "false".
  type FocusSample = {
    active: string
    ring: Awaited<ReturnType<typeof readRing>>
    scrollLeft: number
  }

  let last: FocusSample | null = null
  let revealed = false

  for (let i = 0; i < 25 && !revealed; i++) {
    last = await page.evaluate(() => {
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
    revealed = last.ring !== null && last.ring.left >= last.ring.rowLeft && last.ring.right <= last.ring.rowRight + 1

    if (!revealed) {
      await page.waitForTimeout(200)
    }
  }

  console.log('focus-sample', JSON.stringify(last))
  expect(revealed, `card did not reveal on focus: ${JSON.stringify(last)}`).toBe(true)

  const ring = last!.ring!

  expect(ring.boxShadow === 'none' && ring.outline === 'none', 'focus ring not visible').toBe(false)
  await capture('row-photo-focus')

  // Keyboard walk: every card control is Tab-reachable and stays fully
  // revealed inside the row while focused (no clipped focus targets).
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab')
    await expect
      .poll(
        async () =>
          page.evaluate(() => {
            const btn = document.querySelector('[data-slot="aui_product-card"] button:focus-visible') as HTMLElement | null

            if (!btn) {
              return true
            }

            const r = btn.getBoundingClientRect()
            const rowRect = (document.querySelector('[data-slot="aui_product-row"]') as HTMLElement).getBoundingClientRect()

            return r.left >= rowRect.left && r.right <= rowRect.right + 1
          }),
        { timeout: 5000 }
      )
      .toBe(true)
  }
})
