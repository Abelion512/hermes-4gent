// Capture full-page screenshots of the browser-hosted Desktop.
//
// Drives the installed Chrome through the DevTools protocol: no extra
// dependency, no Electron. Used by .github/workflows/pr-screenshots.yml, which
// starts the gateway that serves the built webapp bundle and then calls this.
//
//   node scripts/ci/pr_screenshots.mjs --url http://127.0.0.1:9120/webapp/ --out shots \
//     --prefix pr114-3c05a76b-
//
// Each case navigates fresh, optionally runs a script in the page (theme
// switches, opening a chat), waits, then writes two PNGs at a 1440x900
// viewport: <prefix><name>.png is the whole page, <prefix><name>-viewport.png
// is the fold. The prefix carries the PR number and head SHA so a file kept
// outside the artifact still says which build it came from.
// --cases takes a JSON file: [{ "name": "dark-ascend", "script": "..." }, ...]

import { spawn, spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'

const WIDTH = 1440
const HEIGHT = 900
const PORT = 9333

function arg(name, fallback = '') {
  const i = process.argv.indexOf(`--${name}`)
  return i === -1 ? fallback : (process.argv[i + 1] ?? fallback)
}

const url = arg('url')
const outDir = arg('out', 'shots')
const prefix = arg('prefix', '')
const settleMs = Number(arg('settle', '9000')) || 9000
if (!url) {
  console.error('usage: pr_screenshots.mjs --url <url> --out <dir> [--cases <json>] [--settle <ms>]')
  process.exit(2)
}

const casesFile = arg('cases')
const cases = casesFile
  ? JSON.parse(readFileSync(casesFile, 'utf8'))
  : [{ name: 'default', script: '' }]

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function findChrome() {
  if (process.env.CHROME_PATH) return process.env.CHROME_PATH
  for (const candidate of ['google-chrome', 'google-chrome-stable', 'chromium-browser', 'chromium']) {
    const found = spawnSync('sh', ['-lc', `command -v ${candidate}`], { encoding: 'utf8' })
    const path = found.status === 0 ? found.stdout.trim() : ''
    if (path) return path
  }
  throw new Error('no Chrome found; set CHROME_PATH')
}

let chrome
let socket
let nextId = 0
const pending = new Map()
const consoleLines = []

function send(method, params = {}) {
  const id = ++nextId
  return new Promise((resolve, reject) => {
    pending.set(id, { resolve, reject })
    socket.send(JSON.stringify({ id, method, params }))
  })
}

async function evaluate(expression) {
  const result = await send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  })
  if (result.exceptionDetails) {
    throw new Error(`page script failed: ${result.exceptionDetails.text}`)
  }
  return result.result?.value
}

async function capture(path, fullPage) {
  // captureBeyondViewport grows the shot to the whole document; the fold shot
  // must leave it off, or both files carry the same picture.
  const shot = await send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: fullPage,
    fromSurface: true
  })
  writeFileSync(path, Buffer.from(shot.data, 'base64'))
}

async function main() {
  mkdirSync(outDir, { recursive: true })
  const profile = mkdtempSync(join(tmpdir(), 'pr-screenshots-chrome-'))
  chrome = spawn(findChrome(), [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--disable-dev-shm-usage',
    `--window-size=${WIDTH},${HEIGHT}`,
    `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${profile}`,
    'about:blank'
  ], { stdio: 'ignore' })

  let target = null
  for (let i = 0; i < 60; i += 1) {
    await sleep(500)
    try {
      const response = await fetch(`http://127.0.0.1:${PORT}/json/list`)
      const list = await response.json()
      target = list.find((entry) => entry.type === 'page')
      if (target) break
    } catch {
      // Chrome is still coming up.
    }
  }
  if (!target) throw new Error('Chrome never exposed a page target')

  socket = new WebSocket(target.webSocketDebuggerUrl)
  await new Promise((resolve, reject) => {
    socket.onopen = resolve
    socket.onerror = () => reject(new Error('DevTools socket failed'))
  })
  socket.onmessage = (event) => {
    const message = JSON.parse(event.data)
    if (message.id && pending.has(message.id)) {
      const { resolve, reject } = pending.get(message.id)
      pending.delete(message.id)
      if (message.error) reject(new Error(JSON.stringify(message.error)))
      else resolve(message.result)
    } else if (message.method === 'Runtime.consoleAPICalled') {
      const text = (message.params.args || []).map((a) => a.value ?? a.description ?? '').join(' ')
      consoleLines.push(`${message.params.type}: ${text}`.slice(0, 300))
    } else if (message.method === 'Runtime.exceptionThrown') {
      consoleLines.push(`exception: ${message.params.exceptionDetails.text}`.slice(0, 300))
    }
  }

  await send('Runtime.enable')
  await send('Page.enable')
  await send('Emulation.setDeviceMetricsOverride', {
    width: WIDTH,
    height: HEIGHT,
    deviceScaleFactor: 1,
    mobile: false
  })

  const report = []
  for (const item of cases) {
    const name = item.name || 'case'
    await send('Page.navigate', { url })
    await sleep(settleMs)
    if (item.script) {
      try {
        await evaluate(item.script)
      } catch (error) {
        consoleLines.push(`case ${name}: ${error.message}`)
      }
      await sleep(Number(item.settle ?? 2500))
    }
    const page = await evaluate(
      'JSON.stringify({ title: document.title, url: location.href, height: document.body.scrollHeight, text: document.body.innerText.slice(0, 600) })'
    )
    await capture(join(outDir, `${prefix}${name}.png`), true)
    await capture(join(outDir, `${prefix}${name}-viewport.png`), false)
    report.push({ name, page: JSON.parse(page) })
    console.log(`captured ${name}: ${page}`)
  }

  writeFileSync(join(outDir, 'report.json'), JSON.stringify({ url, cases: report, console: consoleLines.slice(-60) }, null, 2))
}

try {
  await main()
} catch (error) {
  console.error(`pr_screenshots failed: ${error.message}`)
  console.error(consoleLines.slice(-20).join('\n'))
  process.exitCode = 1
} finally {
  try { socket?.close() } catch { /* ignore */ }
  chrome?.kill('SIGKILL')
}
