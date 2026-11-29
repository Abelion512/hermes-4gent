/**
 * Visual evidence for the native product row (```listing with kind:"product").
 *
 * The mock provider answers with a product fence; the real renderer draws it. The spec
 * asserts the row and its detail popup at a desktop and a narrow window width, in light
 * and dark, and attaches a full-window screenshot of each state to the test results.
 * Photos are left out on purpose: the renderer only loads https images and the mock
 * backend has no network, so a photo would only test the broken-image fallback.
 */

import { type MockBackendFixture, setupMockBackend, waitForAppReady } from './fixtures'
import { expect, test } from './test'

const PRODUCTS = [
  {
    catches: ['Soldered RAM'],
    facts: ['16 GB RAM', 'OLED'],
    kind: 'product',
    links: ['https://shop.example/a'],
    note: 'Light and quiet.',
    price: 'Rp 15.000.000',
    pros: ['Long battery', 'Bright screen'],
    title: 'Laptop A'
  },
  { facts: ['14 inch'], kind: 'product', note: 'Second note.', price: 'Rp 9.000.000', pros: ['Cheap'], title: 'Laptop B' },
  { kind: 'product', price: 'Rp 12.000.000', title: 'Laptop C' }
]

const REPLY = ['Here are three options.', '', '```listing', JSON.stringify(PRODUCTS), '```'].join('\n')

let fixture: MockBackendFixture | null = null

test.beforeAll(async () => {
  fixture = await setupMockBackend({ mockServer: { replyForPrompt: () => REPLY } })
  await waitForAppReady(fixture, 120_000)

  // Same combined proof as the photo spec: boot the renderer on the Paper
  // Gray skin so these captures share the agreed palette, not the default.
  await fixture.page.evaluate(() => window.localStorage.setItem('hermes-desktop-theme-v2', 'paper'))
  await fixture.page.reload()
  await waitForAppReady(fixture, 120_000)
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

test('product row renders and opens its detail at desktop and narrow widths, light and dark', async () => {
  test.setTimeout(240_000)

  const page = fixture!.page
  const composer = page.locator('[contenteditable="true"]').first()

  await composer.click()
  await composer.type('compare three laptops')
  await page.keyboard.press('Enter')

  const cards = page.locator('[data-slot="aui_product-card"]')

  await expect(cards).toHaveCount(3, { timeout: 60_000 })
  await expect(page.getByText('Rp 15.000.000')).toBeVisible()

  for (const [label, width] of [['desktop', 1400], ['narrow', 480]] as const) {
    for (const scheme of ['dark', 'light'] as const) {
      await setWindow(width, scheme)

      const tag = `${label}-${scheme}`

      await expect(cards).toHaveCount(3)
      // No page-level horizontal overflow: only the row itself may scroll.
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)

      expect(overflow, `${tag}: page overflows horizontally`).toBeLessThanOrEqual(1)
      await capture(`row-${tag}`)

      await page.getByText('Laptop A', { exact: true }).first().click()

      const dialog = page.getByRole('dialog')

      await expect(dialog).toBeVisible()
      await expect(dialog.getByText('Long battery')).toBeVisible()
      await expect(dialog.getByText('Soldered RAM')).toBeVisible()
      await capture(`detail-${tag}`)
      await page.keyboard.press('Escape')
      await expect(dialog).toBeHidden()
    }
  }
})
