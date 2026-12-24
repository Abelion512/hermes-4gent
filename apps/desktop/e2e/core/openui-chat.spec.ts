/**
 * The chat's answer cards, drawn by OpenUI in the running Webapp.
 *
 * Two passes, and the pictures are the point of both:
 *
 *  - the switch off (`localStorage['hermes.aero.openui'] = '0'`): the card is the
 *    baseline one, and no OpenUI card is in the DOM at all;
 *  - the switch on, which is the product's default: every one of the twelve
 *    `::ui` kinds is drawn by `@openuidev/intelligent-ui-library`, measured and
 *    photographed full-page, and the report counts OpenUI cards against baseline
 *    ones and against the two failure states (`rejected`, `unavailable`).
 *
 * The unit suite locks the program each kind becomes; this spec is the only
 * place that proves the library draws it where a reader sees it.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, type Locator, test } from '@playwright/test'

import { composer, send, shootElement, webappLaunchLink, withWebapp } from './harness'

const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

/** The one switch. `0` turns every OpenUI surface off without a rebuild. */
const SWITCH = 'hermes.aero.openui'
/** The one door out of OpenUI, read from the address bar (see openui-surface.tsx). */
const OPENUI_DOOR = 'openui'

type Card = { kind: string; marker: string; directive: string }

/** The same twelve cards the baseline spec measures, so the two pictures are of one vocabulary. */
/**
 * Photograph one card, but only after it has stopped being redrawn.
 *
 * The library swaps its subtree while a card settles (fonts, theme, the next
 * frame's layout), so a node that passed `toBeVisible` can be gone by the time
 * the screenshot scrolls it into view: "Node is either not visible or not an
 * HTMLElement", the failure that took the whole lane down. Poll the same
 * locator until two reads agree that the node is attached and holds the same
 * box, then take the picture of that node.
 */
async function settledCard(drawn: Locator, path: string): Promise<void> {
  await drawn.scrollIntoViewIfNeeded()

  let previous = ''

  await expect
    .poll(
      async () => {
        const now = await drawn.evaluate(element => {
          const box = element.getBoundingClientRect()

          return `${element.isConnected}:${Math.round(box.width)}x${Math.round(box.height)}@${Math.round(box.top)}`
        })

        const settled = now === previous
        previous = now

        return settled
      },
      { intervals: [200, 200, 400, 800], message: 'the card stopped being redrawn', timeout: 30_000 }
    )
    .toBe(true)

  // The poll proves the card settled; it cannot stop the library from swapping the
  // node one last time. Capture through the retrying helper so a swap between the
  // poll and the shot is a second attempt, not a dead lane.
  await shootElement(drawn, path)
}

const CARDS: Card[] = [
  {
    kind: 'wizard',
    marker: 'U20-openuiwizard',
    directive:
      '::ui{version="1" id="e2e-wizard" kind="wizard" title="Siapkan rilis 0.24" steps="Jalankan unit test|Perbaiki typecheck|Minta review|Deploy ke server"}'
  },
  {
    kind: 'choice',
    marker: 'U20-openuichoice',
    directive:
      '::ui{version="1" id="e2e-choice" kind="choice" title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date" step="2" of="4"}'
  },
  {
    kind: 'status',
    marker: 'U20-openuistatus',
    directive:
      '::ui{version="1" id="e2e-status" kind="status" title="Cek situs sebelum rilis" items="Halaman depan:siap|Form kontak:gagal|Pembayaran:belum dicek|Email konfirmasi:siap"}'
  },
  {
    kind: 'table',
    marker: 'U20-openuitable',
    directive:
      '::ui{version="1" id="e2e-table" kind="table" title="Tiga toko, satu laptop" columns="Toko|Harga (Rp)|Stok (unit)" rows="Plaza IT;8.450.000;12|Era Blue;8.900.000;3|Tokopedia;8.299.000;41"}'
  },
  {
    kind: 'compare',
    marker: 'U20-openuicompare',
    directive:
      '::ui{version="1" id="e2e-compare" kind="compare" title="Dua toko, satu laptop" left="Harga: Rp8.299.000|Garansi: 1 tahun|Kirim dari Surabaya: 2 hari" right="Harga: Rp8.450.000|Garansi: 2 tahun|Kirim dari Surabaya: 1 hari" pick="left"}'
  },
  {
    kind: 'form',
    marker: 'U20-openuiform',
    directive:
      '::ui{version="1" id="e2e-form" kind="form" title="Data pengiriman" fields="Nama lengkap|Nomor WhatsApp|Alamat kirim" submit="Simpan data"}'
  },
  {
    kind: 'trace',
    marker: 'U20-openuitrace',
    directive:
      '::ui{version="1" id="e2e-trace" kind="trace" title="Cara saya sampai ke jawaban" steps="Baca berkas kontrak yang dikirim klien|Cari klausul denda di bagian 4|Bandingkan dengan versi tahun lalu|Tulis ringkasan tiga baris"}'
  },
  {
    kind: 'flow',
    marker: 'U20-openuiflow',
    directive:
      '::ui{version="1" id="e2e-flow" kind="flow" title="Alur pengiriman" nodes="Kumpulkan|Olah|Kirim" details="Barang dikumpulkan di gudang.|Dipilah per alamat.|Kurir membawa paket."}'
  },
  {
    kind: 'chart',
    marker: 'U20-openuichart',
    directive:
      '::ui{version="1" id="e2e-chart" kind="chart" title="Pesanan per hari" labels="Senin|Selasa|Rabu" values="12|4|0" unit="pesanan" source="Rekap toko 14 Des"}'
  },
  {
    kind: 'map',
    marker: 'U20-openuimap',
    directive: '::ui{version="1" id="e2e-map" kind="map" title="Tiga titik" places="Kantor;1.2;110.3|Rumah;1.4;110.5"}'
  },
  {
    kind: 'interview',
    marker: 'U20-openuiinterview',
    directive:
      '::ui{version="1" id="e2e-interview" kind="interview" title="Rencana akhir pekan" groups="Untuk siapa?|Berapa lama?" g1_options="Keluarga|Teman" g2_options="Sehari|Dua hari"}'
  },
  {
    kind: 'quiz',
    marker: 'U20-openuiquiz',
    directive:
      '::ui{version="1" id="e2e-quiz" kind="quiz" title="Kuis singkat" questions="Ibu kota Jawa Timur?" q1_options="Surabaya|Malang|Kediri" q1_answer="A"}'
  }
]

/** What the page says it drew: OpenUI cards, baseline cards, and the two failure states. */
type Counts = { baseline: number; loading: number; openui: number; rejected: number; unavailable: number }

const countCards = (page: Parameters<typeof send>[0]) =>
  page.evaluate((): Counts => {
    const all = document.querySelectorAll('[data-aero-kind]').length
    const openui = document.querySelectorAll('[data-aero-openui="card"]').length

    return {
      baseline: all - openui,
      loading: document.querySelectorAll('[data-aero-openui="loading"]').length,
      openui,
      rejected: document.querySelectorAll('[data-aero-openui="rejected"]').length,
      unavailable: document.querySelectorAll('[data-aero-openui="unavailable"]').length
    }
  })

test('the door closed leaves the directive as prose and no OpenUI card at all', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('openui-chat-off', async (sandbox, provider, browser) => {
    const choice = CARDS.find(card => card.kind === 'choice')!
    provider.script(choice.marker, [{ text: ['Ini kartunya.', `\n${choice.directive}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()

    try {
      // The switch that used to live in localStorage (`hermes.aero.openui`) is
      // gone with the flag; the one door left is the address bar, read when the
      // app boots. The launch page drops its own query on the way to the app, so
      // the app is loaded once to earn its session, then booted again with the
      // door closed on the app's own URL.
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      const appUrl = new URL(page.url())
      appUrl.hash = `${appUrl.hash.replace(/^#/, '')}&${OPENUI_DOOR}=0`
      await page.goto(appUrl.toString())
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${choice.marker} tampilkan kartu`)

      // The door being closed is a POSITIVE fact: the directive comes back as
      // the prose it arrived as. Assert that first — a card count of zero on a
      // page that has not drawn anything yet proves nothing.
      await expect(page.getByText('::ui{', { exact: false }).first(), 'the directive stayed prose').toBeVisible({
        timeout: 120_000
      })

      const counts = await countCards(page)
      expect(counts.openui, 'OpenUI drew nothing').toBe(0)
      await expect(page.locator('[data-aero-openui]'), 'no OpenUI surface with the door closed').toHaveCount(0)

      await page.screenshot({ path: join(out, 'openui-chat-off-full.png'), fullPage: true })
      writeFileSync(
        join(out, 'openui-chat-off.txt'),
        `openui=${OPENUI_DOOR}=0 openui=${counts.openui} baseline=${counts.baseline} rejected=${counts.rejected} unavailable=${counts.unavailable}\n`
      )
    } finally {
      await context.close()
    }
  })
})

test('the choice card carries a 44px submit with no radius, in the OpenUI path', async ({}, testInfo) => {
  test.setTimeout(900_000)

  // The baseline geometry spec seeds this switch off, so this is the only place the
  // target is measured where a reader actually sees it. The 44px is the app's own
  // standard (the baseline cards keep it); the library's own "sm" button is 32px.
  await withWebapp('openui-chat-target', async (sandbox, provider, browser) => {
    const choice = CARDS.find(card => card.kind === 'choice')!
    provider.script(choice.marker, [{ text: ['Ini kartunya.', `\n${choice.directive}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${choice.marker} tampilkan kartu`)

      const drawn = page.locator('[data-aero-openui="card"][data-aero-kind="choice"]').last()
      await expect(drawn, 'the choice card is drawn by OpenUI').toBeVisible({ timeout: 120_000 })

      const submit = drawn.getByRole('button', { name: 'Kirim pilihan' })
      await expect(submit, 'the choice card has its submit').toBeVisible({ timeout: 60_000 })

      const measured = await submit.evaluate(button => ({
        height: Math.round(button.getBoundingClientRect().height),
        radius: getComputedStyle(button).borderRadius
      }))

      await settledCard(drawn, join(out, 'openui-chat-choice-target.png'))
      writeFileSync(
        join(out, 'openui-chat-choice-target.txt'),
        `submit height=${measured.height} radius=${measured.radius}\n`
      )

      expect(measured.height, 'the choice submit is a 44px target').toBe(44)
      // An action is words in full ink, not a pill: the same shape the baseline keeps.
      expect(measured.radius, 'an action carries no radius').toBe('0px')
    } finally {
      await context.close()
    }
  })
})

test('every ::ui kind is drawn by OpenUI in the running chat', async ({}, testInfo) => {
  test.setTimeout(1_800_000)

  await withWebapp('openui-chat', async (sandbox, provider, browser) => {
    for (const card of CARDS) {
      provider.script(card.marker, [{ text: ['Ini kartunya.', `\n${card.directive}\n`] }])
    }

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      const report: string[] = []

      for (const card of CARDS) {
        await send(page, `${card.marker} tampilkan kartu`)

        // The wrapper appears first (`loading`) and turns into the library's own
        // subtree; waiting on `card` is waiting on the library having drawn it.
        const drawn = page.locator(`[data-aero-openui="card"][data-aero-kind="${card.kind}"]`).last()
        await expect(drawn, `${card.kind} is drawn by OpenUI`).toBeVisible({ timeout: 120_000 })

        const measured = await drawn.evaluate(element => {
          const box = element.getBoundingClientRect()

          return {
            buttons: element.querySelectorAll('button').length,
            height: Math.round(box.height),
            text: (element.textContent ?? '').trim().length,
            width: Math.round(box.width)
          }
        })

        // A card that carries no words is a drawing failure the wrapper cannot see.
        expect(measured.text, `${card.kind} carries its words`).toBeGreaterThan(0)
        expect(measured.height, `${card.kind} has a body`).toBeGreaterThan(24)

        // The card first: a full-page capture scrolls the thread and can virtualise
        // the node away before the card's own picture is taken.
        await settledCard(drawn, join(out, `openui-chat-${card.kind}-card.png`))
        await page.screenshot({ path: join(out, `openui-chat-${card.kind}.png`), fullPage: true })

        report.push(
          `${card.kind}: renderer=openui textLen=${measured.text} buttons=${measured.buttons} ` +
            `height=${measured.height} width=${measured.width}`
        )
      }

      const counts = await countCards(page)
      const summary = [
        `switch=${SWITCH} (default, nothing stored)`,
        `cards on screen: openui=${counts.openui} baseline=${counts.baseline} loading=${counts.loading} rejected=${counts.rejected} unavailable=${counts.unavailable}`,
        ...report
      ].join('\n')

      // Every card still mounted was drawn by OpenUI and none fell back. The loop
      // above is the per-kind proof; this is the count of what the transcript holds
      // on screen at the end, which a virtualised thread may keep below twelve.
      expect(counts.openui, 'the cards on screen are OpenUI cards').toBeGreaterThan(0)
      expect(counts.baseline, 'no card fell back to the baseline').toBe(0)
      expect(counts.rejected + counts.unavailable, 'the library rejected nothing').toBe(0)

      writeFileSync(join(out, 'openui-chat-report.txt'), `${summary}\n`)
      console.log(`OPENUI CHAT >>>\n${summary}`)
    } finally {
      await context.close()
    }
  })
})
