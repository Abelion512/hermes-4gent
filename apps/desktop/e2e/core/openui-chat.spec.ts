/**
 * The chat's answer cards, drawn by OpenUI in the running Webapp, with no plugin
 * installed: OpenUI is core chat UI, so nothing here turns a plugin on and no
 * switch decides whether a card exists.
 *
 * Three passes, and the pictures are the point of all of them:
 *
 *  - a plain answer draws no card at all: the text stays the text it was, which is
 *    the Markdown fallback a reader gets when the model writes prose;
 *  - every one of the eleven `::ui` kinds the grammar names is drawn by
 *    `@openuidev/intelligent-ui-library`, measured and photographed full-page, and
 *    the report counts OpenUI cards against fallbacks and against the two failure
 *    states (`rejected`, `unavailable`). A kind that never arrives is recorded and
 *    the pass carries on, so one gap cannot hide the kinds behind it;
 *  - a `map` directive, which the grammar no longer names because the pinned
 *    library ships no Map component, falls back to its own text instead of waiting
 *    on a card that never comes.
 *
 * The unit suite locks the program each kind becomes; this spec is the only place
 * that proves the library draws it where a reader sees it.
 */

import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { expect, test } from '@playwright/test'

import { composer, send, webappLaunchLink, withWebapp } from './harness'

const OUT = (fallback: string) => process.env.AERO_E2E_OUT || fallback

type Card = { kind: string; marker: string; directive: string }

/** The eleven cards core draws; the baseline spec still measures twelve, `map` included. */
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
      '::ui{version="1" id="e2e-compare" kind="compare" title="Dua toko, satu laptop" leftTitle="Plaza IT" rightTitle="Era Blue" left="Harga: Rp8.299.000|Garansi: 1 tahun|Kirim dari Surabaya: 2 hari" right="Harga: Rp8.450.000|Garansi: 2 tahun|Kirim dari Surabaya: 1 hari" pick="left"}'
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
    const all = document.querySelectorAll('[data-openui-kind]').length
    const openui = document.querySelectorAll('[data-openui="card"]').length

    return {
      baseline: all - openui,
      loading: document.querySelectorAll('[data-openui="loading"]').length,
      openui,
      rejected: document.querySelectorAll('[data-openui="rejected"]').length,
      unavailable: document.querySelectorAll('[data-openui="unavailable"]').length
    }
  })

test('a plain answer draws no card, only its own text', async ({}, testInfo) => {
  test.setTimeout(900_000)

  await withWebapp('openui-chat-plain', async (sandbox, provider, browser) => {
    const choice = CARDS.find(card => card.kind === 'choice')!
    provider.script(choice.marker, [{ text: ['Ini jawaban biasa tanpa kartu.'] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${choice.marker} jawab biasa saja`)

      await expect(page.getByText('Ini jawaban biasa tanpa kartu.').last()).toBeVisible({ timeout: 120_000 })

      const counts = await countCards(page)
      expect(counts.openui, 'a plain answer drew no card').toBe(0)

      await page.screenshot({ path: join(out, 'openui-chat-plain-full.png'), fullPage: true })
      writeFileSync(
        join(out, 'openui-chat-plain.txt'),
        `openui=${counts.openui} fallbacks=${counts.baseline} rejected=${counts.rejected} unavailable=${counts.unavailable}\n`
      )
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
      const failures: string[] = []

      for (const card of CARDS) {
        await send(page, `${card.marker} tampilkan kartu`)

        // The wrapper appears first (`loading`) and turns into the library's own
        // subtree; waiting on `card` is waiting on the library having drawn it.
        const drawn = page.locator(`[data-openui="card"][data-openui-kind="${card.kind}"]`).last()

        try {
          await expect(drawn, `${card.kind} is drawn by OpenUI`).toBeVisible({ timeout: 120_000 })

          // The thread skips layout for off-screen turns (`content-visibility:auto`
          // on every row), and a skipped row reports a zero box for everything
          // inside it — text intact, height 0. Bring the card on screen, then wait
          // until the very element this pass measures has a real body.
          await drawn.scrollIntoViewIfNeeded()
          await expect
            .poll(async () => Math.round((await drawn.boundingBox())?.height ?? 0), {
              message: `${card.kind} has a laid-out body`,
              timeout: 30_000
            })
            .toBeGreaterThan(24)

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

          await page.screenshot({ path: join(out, `openui-chat-${card.kind}.png`), fullPage: true })
          await drawn.screenshot({ path: join(out, `openui-chat-${card.kind}-card.png`) })

          report.push(
            `${card.kind}: renderer=openui textLen=${measured.text} buttons=${measured.buttons} ` +
              `height=${measured.height} width=${measured.width}`
          )
        } catch (error) {
          // One kind that cannot be drawn, laid out or measured must not hide the
          // kinds after it: record it, photograph what the reader got, and keep
          // going, so the report still covers the whole vocabulary and every gap is
          // named at the end.
          failures.push(`${card.kind}: ${(error as Error).message.split('\n')[0]}`)
          await page.screenshot({ path: join(out, `openui-chat-${card.kind}-missing.png`), fullPage: true })
        }
      }

      const counts = await countCards(page)
      const summary = [
        'aero plugin: not installed in this build',
        `cards on screen: openui=${counts.openui} baseline=${counts.baseline} loading=${counts.loading} rejected=${counts.rejected} unavailable=${counts.unavailable}`,
        ...report,
        ...(failures.length > 0 ? ['missing kinds:', ...failures] : [])
      ].join('\n')

      // Written before the assertions so the artifact lands even when a kind failed.
      writeFileSync(join(out, 'openui-chat-report.txt'), `${summary}\n`)
      console.log(`OPENUI CHAT >>>\n${summary}`)

      expect(failures, `every ::ui kind is drawn by OpenUI (${failures.join(' | ')})`).toEqual([])

      // Every card still mounted was drawn by OpenUI and none fell back. The loop
      // above is the per-kind proof; this is the count of what the transcript holds
      // on screen at the end, which a virtualised thread may keep below eleven.
      expect(counts.openui, 'the cards on screen are OpenUI cards').toBeGreaterThan(0)
      expect(counts.baseline, 'no card fell back to the baseline').toBe(0)
      expect(counts.rejected + counts.unavailable, 'the library rejected nothing').toBe(0)
    } finally {
      await context.close()
    }
  })
})

test('a map directive falls back to its own text, because the library draws no map', async ({}, testInfo) => {
  test.setTimeout(600_000)

  await withWebapp('openui-chat-map', async (sandbox, provider, browser) => {
    const marker = 'U20-openuimap'
    const directive =
      '::ui{version="1" id="e2e-map" kind="map" title="Tiga titik" places="Kantor;1.2;110.3|Rumah;1.4;110.5"}'
    provider.script(marker, [{ text: ['Ini kartunya.', `\n${directive}\n`] }])

    const out = OUT(testInfo.outputPath())
    mkdirSync(out, { recursive: true })

    const context = await browser.newContext({ colorScheme: 'dark', viewport: { width: 1280, height: 900 } })
    const page = await context.newPage()

    try {
      await page.goto(webappLaunchLink(sandbox))
      await expect(composer(page)).toBeVisible({ timeout: 120_000 })

      await send(page, `${marker} tampilkan kartu`)

      // The grammar no longer names `map`: the pinned library has no Map component,
      // so the directive draws no card and the reader keeps the words it came with.
      const fallback = page.locator('[data-openui="unavailable"]').last()
      await expect(fallback, 'the map directive falls back to its own text').toBeVisible({ timeout: 60_000 })
      await expect(fallback, 'the map directive keeps its attributes on screen').toContainText('places="Kantor')

      const counts = await countCards(page)
      expect(counts.openui, 'no OpenUI card is drawn for a map').toBe(0)
      expect(counts.rejected + counts.unavailable, 'the map directive is the one that fell back').toBe(1)

      await page.screenshot({ path: join(out, 'openui-chat-map-fallback.png'), fullPage: true })
      writeFileSync(
        join(out, 'openui-chat-map.txt'),
        `openui=${counts.openui} baseline=${counts.baseline} rejected=${counts.rejected} unavailable=${counts.unavailable}\n`
      )
    } finally {
      await context.close()
    }
  })
})
