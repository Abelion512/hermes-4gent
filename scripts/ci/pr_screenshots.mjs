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
//
// All validation and browser driving live in exported functions so the test
// suite can exercise malformed input, dropped sockets and a real Chrome
// without shelling out.

import { spawn } from 'node:child_process'
import {
  accessSync,
  constants,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import process from 'node:process'
import { fileURLToPath } from 'node:url'

export const WIDTH = 1440
export const HEIGHT = 900
export const DEFAULT_OUT_DIR = 'shots'
export const DEFAULT_SETTLE_MS = 9000
export const DEFAULT_CASE_SETTLE_MS = 2500
export const DEFAULT_TIMEOUT_MS = 30000
export const MAX_DURATION_MS = 3_600_000
export const MAX_CONSOLE_LINE = 300
export const REPORT_CONSOLE_LINES = 60
export const CHROME_PROFILE_PREFIX = 'pr-screenshots-chrome-'
export const CHROME_CANDIDATES = ['google-chrome', 'google-chrome-stable', 'chromium-browser', 'chromium']
export const PAGE_INFO_EXPRESSION =
  'JSON.stringify({ title: document.title ?? "", url: location.href ?? "", ' +
  'height: Math.max(document.body?.scrollHeight ?? 0, document.documentElement?.scrollHeight ?? 0), ' +
  'text: String(document.body?.innerText ?? document.documentElement?.innerText ?? "").slice(0, 600) })'
export const USAGE =
  'usage: pr_screenshots.mjs --url <url> [--out <dir>] [--prefix <prefix>] ' +
  '[--cases <json>] [--settle <ms>] [--timeout <ms>]'
export const DEFAULT_CASES = Object.freeze([Object.freeze({ name: 'default', script: '', settle: null })])

const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const CASE_NAME = /^[A-Za-z0-9][A-Za-z0-9._ -]{0,63}$/
const OPTION_NAMES = new Set(['url', 'out', 'prefix', 'cases', 'settle', 'timeout'])
const CASE_FIELDS = new Set(['name', 'script', 'settle'])

export class UsageError extends Error {
  constructor(message) {
    super(message)
    this.name = 'UsageError'
  }
}

export function parseMilliseconds(raw, { name = 'value', fallback, allowZero = true } = {}) {
  if (raw === undefined || raw === null) {
    if (fallback !== undefined) return fallback
    throw new UsageError(`${name} is required`)
  }
  const text = String(raw).trim()
  if (text === '') {
    if (fallback !== undefined) return fallback
    throw new UsageError(`${name} must be a whole number of milliseconds`)
  }
  if (!/^\d+$/.test(text)) {
    throw new UsageError(`${name} must be a whole number of milliseconds, got ${JSON.stringify(String(raw))}`)
  }
  const value = Number(text)
  if (!Number.isSafeInteger(value)) {
    throw new UsageError(`${name} is too large, got ${JSON.stringify(String(raw))}`)
  }
  if (value > MAX_DURATION_MS) {
    throw new UsageError(`${name} must be at most ${MAX_DURATION_MS} ms, got ${value}`)
  }
  if (!allowZero && value === 0) {
    throw new UsageError(`${name} must be greater than 0 ms`)
  }
  return value
}

function validateUrl(raw) {
  if (typeof raw !== 'string' || raw.trim() === '') {
    throw new UsageError('--url is required')
  }
  let parsed
  try {
    parsed = new URL(raw)
  } catch {
    throw new UsageError(`--url is not a valid URL: ${JSON.stringify(raw)}`)
  }
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    throw new UsageError(`--url must use http or https, got ${parsed.protocol}`)
  }
  return raw
}

export function validatePrefix(raw) {
  const prefix = raw === undefined || raw === null ? '' : String(raw)
  if (
    prefix.includes('\0') || prefix.includes('..') || prefix.startsWith('.') ||
    /[\\/]/.test(prefix) || /[\x00-\x1f\x7f]/.test(prefix)
  ) {
    throw new UsageError(`--prefix must be a plain file prefix, got ${JSON.stringify(prefix)}`)
  }
  return prefix
}

export function validateOutputPath(raw) {
  const outDir = raw === undefined || raw === null ? DEFAULT_OUT_DIR : String(raw)
  if (outDir.trim() === '' || outDir.includes('\0')) {
    throw new UsageError('--out must name a directory')
  }
  return outDir
}

export function validateCaseName(raw, index) {
  const where = `case ${index + 1}`
  if (typeof raw !== 'string') {
    throw new Error(`${where}: name must be a string`)
  }
  const name = raw.trim()
  if (!CASE_NAME.test(name)) {
    throw new Error(
      `${where}: name ${JSON.stringify(raw)} must be 1-64 characters ` +
      '(letters, digits, dot, underscore, space or hyphen, starting with a letter or digit)'
    )
  }
  return name
}

export function parseArgs(argv = []) {
  const values = new Map()
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i]
    if (typeof token !== 'string') throw new UsageError('arguments must be strings')
    if (!token.startsWith('--') || token === '--') {
      throw new UsageError(`unexpected argument: ${token}`)
    }
    const equals = token.indexOf('=')
    const name = equals === -1 ? token.slice(2) : token.slice(2, equals)
    if (!OPTION_NAMES.has(name)) throw new UsageError(`unknown option: --${name}`)
    if (values.has(name)) throw new UsageError(`option --${name} given more than once`)
    let value
    if (equals !== -1) {
      value = token.slice(equals + 1)
    } else {
      if (i + 1 >= argv.length) throw new UsageError(`option --${name} needs a value`)
      value = argv[i + 1]
      if (value.startsWith('--')) throw new UsageError(`option --${name} needs a value`)
      i += 1
    }
    values.set(name, value)
  }
  const casesRaw = values.get('cases')
  if (casesRaw !== undefined && casesRaw.trim() === '') {
    throw new UsageError('--cases needs a file path')
  }
  return {
    url: validateUrl(values.get('url')),
    outDir: validateOutputPath(values.get('out')),
    prefix: validatePrefix(values.get('prefix')),
    casesFile: casesRaw ?? '',
    settleMs: parseMilliseconds(values.get('settle'), { name: '--settle', fallback: DEFAULT_SETTLE_MS }),
    timeoutMs: parseMilliseconds(values.get('timeout'), {
      name: '--timeout',
      fallback: DEFAULT_TIMEOUT_MS,
      allowZero: false
    })
  }
}

function parseCaseSettle(raw, index) {
  if (raw === undefined) return null
  if (typeof raw !== 'number' || !Number.isFinite(raw) || !Number.isInteger(raw) || raw < 0) {
    throw new Error(`case ${index + 1}: settle must be a finite non-negative whole number of milliseconds`)
  }
  if (raw > MAX_DURATION_MS) {
    throw new Error(`case ${index + 1}: settle must be at most ${MAX_DURATION_MS} ms`)
  }
  return raw
}

export function parseCases(text, { source = 'cases' } = {}) {
  if (typeof text !== 'string') throw new Error(`${source}: cases must be text`)
  const clean = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text
  if (clean.trim() === '') throw new Error(`${source}: file is empty`)
  let raw
  try {
    raw = JSON.parse(clean)
  } catch (error) {
    throw new Error(`${source}: not valid JSON (${error.message})`)
  }
  if (!Array.isArray(raw)) throw new Error(`${source}: expected a JSON array of cases`)
  if (raw.length === 0) throw new Error(`${source}: list at least one case`)
  const seen = new Map()
  return raw.map((item, index) => {
    if (item === null || typeof item !== 'object' || Array.isArray(item)) {
      throw new Error(`case ${index + 1}: must be an object`)
    }
    const unknown = Object.keys(item).filter((key) => !CASE_FIELDS.has(key))
    if (unknown.length > 0) {
      throw new Error(`case ${index + 1}: unknown field(s): ${unknown.join(', ')}`)
    }
    const name = item.name === undefined ? `case-${index + 1}` : validateCaseName(item.name, index)
    const key = name.toLowerCase()
    if (seen.has(key)) {
      throw new Error(`case ${index + 1}: name ${JSON.stringify(name)} duplicates case ${seen.get(key) + 1}`)
    }
    seen.set(key, index)
    if (item.script !== undefined && typeof item.script !== 'string') {
      throw new Error(`case ${index + 1}: script must be a string`)
    }
    return {
      name,
      script: item.script ?? '',
      settle: parseCaseSettle(item.settle, index)
    }
  })
}

export function defaultIsExecutable(path) {
  try {
    if (!statSync(path).isFile()) return false
    accessSync(path, constants.X_OK)
    return true
  } catch {
    return false
  }
}

export function findChrome({
  env = process.env,
  platform = process.platform,
  isExecutable = defaultIsExecutable,
  candidates = CHROME_CANDIDATES
} = {}) {
  const explicit = typeof env.CHROME_PATH === 'string' ? env.CHROME_PATH.trim() : ''
  if (explicit) {
    if (!isExecutable(explicit)) {
      throw new Error(`CHROME_PATH is not an executable file: ${explicit}`)
    }
    return explicit
  }
  const pathValue = env.PATH ?? env.Path ?? ''
  const directories = pathValue.split(platform === 'win32' ? ';' : ':').filter(Boolean)
  const extensions = platform === 'win32' ? ['', '.exe', '.cmd', '.bat'] : ['']
  for (const candidate of candidates) {
    for (const directory of directories) {
      for (const extension of extensions) {
        const path = join(directory, `${candidate}${extension}`)
        if (isExecutable(path)) return path
      }
    }
  }
  if (platform === 'darwin') {
    for (const path of [
      '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
      '/Applications/Chromium.app/Contents/MacOS/Chromium'
    ]) {
      if (isExecutable(path)) return path
    }
  }
  throw new Error('no Chrome found; set CHROME_PATH or install google-chrome/chromium')
}

export function parsePageInfo(raw) {
  if (typeof raw !== 'string') throw new Error('page info was not a JSON string')
  let data
  try {
    data = JSON.parse(raw)
  } catch (error) {
    throw new Error(`page info was not valid JSON (${error.message})`)
  }
  if (data === null || typeof data !== 'object' || Array.isArray(data)) {
    throw new Error('page info was not a JSON object')
  }
  const height = Number(data.height)
  return {
    title: typeof data.title === 'string' ? data.title : '',
    url: typeof data.url === 'string' ? data.url : '',
    height: Number.isFinite(height) ? height : 0,
    text: typeof data.text === 'string' ? data.text.slice(0, 600) : ''
  }
}

export class CdpClient {
  constructor({
    WebSocketImpl = globalThis.WebSocket,
    commandTimeoutMs = DEFAULT_TIMEOUT_MS,
    openTimeoutMs = commandTimeoutMs,
    onConsole = () => {},
    onException = () => {},
    onProtocolLine = () => {}
  } = {}) {
    this.WebSocketImpl = WebSocketImpl
    this.commandTimeoutMs = commandTimeoutMs
    this.openTimeoutMs = openTimeoutMs
    this.onConsole = onConsole
    this.onException = onException
    this.onProtocolLine = onProtocolLine
    this.socket = null
    this.nextId = 0
    this.pending = new Map()
    this.waiters = new Map()
    this.open = false
    this.closed = false
  }

  async connect(wsUrl) {
    if (typeof wsUrl !== 'string' || wsUrl === '') throw new Error('DevTools socket URL is empty')
    if (typeof this.WebSocketImpl !== 'function') {
      throw new Error('this Node runtime has no WebSocket client')
    }
    const socket = new this.WebSocketImpl(wsUrl)
    this.socket = socket
    this.closed = false
    await new Promise((resolveOpen, rejectOpen) => {
      let settled = false
      const finish = (error) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        if (error) {
          this.open = false
          this.closed = true
          try { socket.close?.() } catch { /* ignore */ }
          rejectOpen(error)
        } else {
          this.open = true
          this.attachHandlers(socket)
          resolveOpen()
        }
      }
      const timer = setTimeout(
        () => finish(new Error(`DevTools socket did not open within ${this.openTimeoutMs}ms`)),
        this.openTimeoutMs
      )
      socket.onopen = () => finish(null)
      socket.onerror = (event) => finish(
        new Error(`DevTools socket failed to open${event?.message ? `: ${event.message}` : ''}`)
      )
      socket.onclose = (event) => finish(
        new Error(`DevTools socket closed before open (code ${event?.code ?? 'unknown'})`)
      )
    })
  }

  attachHandlers(socket) {
    socket.onmessage = (event) => this.handleMessage(event?.data)
    socket.onclose = (event) => this.handleDisconnect(
      new Error(`DevTools socket closed${event?.code ? ` (code ${event.code})` : ''}`)
    )
    socket.onerror = (event) => this.handleDisconnect(
      new Error(`DevTools socket error${event?.message ? `: ${event.message}` : ''}`)
    )
  }

  handleDisconnect(error) {
    this.open = false
    this.closed = true
    this.rejectAll(error)
  }

  rejectAll(error) {
    for (const entry of this.pending.values()) {
      clearTimeout(entry.timer)
      entry.reject(error)
    }
    this.pending.clear()
    for (const set of this.waiters.values()) {
      for (const waiter of set) {
        clearTimeout(waiter.timer)
        waiter.reject(error)
      }
    }
    this.waiters.clear()
  }

  handleMessage(raw) {
    let message
    try {
      message = JSON.parse(typeof raw === 'string' ? raw : String(raw))
    } catch (error) {
      this.onProtocolLine(`protocol: ignored unreadable DevTools message (${error.message})`)
      return
    }
    if (message === null || typeof message !== 'object') return
    if (message.id !== undefined) {
      const entry = this.pending.get(message.id)
      if (!entry) return
      this.pending.delete(message.id)
      clearTimeout(entry.timer)
      if (message.error) {
        const detail = message.error.message
          ? `${message.error.message}${message.error.code ? ` (${message.error.code})` : ''}`
          : JSON.stringify(message.error)
        entry.reject(new Error(`DevTools ${entry.method} failed: ${detail}`))
      } else {
        entry.resolve(message.result ?? {})
      }
      return
    }
    if (message.method === 'Runtime.consoleAPICalled') {
      const params = message.params || {}
      const text = (params.args || []).map((arg) => arg?.value ?? arg?.description ?? '').join(' ')
      this.onConsole(String(params.type ?? 'log'), text.slice(0, MAX_CONSOLE_LINE))
    } else if (message.method === 'Runtime.exceptionThrown') {
      const details = message.params?.exceptionDetails || {}
      const text = details.exception?.description ?? details.text ?? ''
      this.onException(String(text).slice(0, MAX_CONSOLE_LINE))
    }
    const set = this.waiters.get(message.method)
    if (set && set.size > 0) {
      const waiters = [...set]
      this.waiters.delete(message.method)
      for (const waiter of waiters) {
        clearTimeout(waiter.timer)
        waiter.resolve(message.params ?? {})
      }
    }
  }

  send(method, params = {}) {
    if (!this.open || !this.socket) {
      return Promise.reject(new Error(`DevTools ${method} cannot be sent: socket is not open`))
    }
    const id = ++this.nextId
    return new Promise((resolveSend, rejectSend) => {
      const timer = setTimeout(() => {
        if (!this.pending.has(id)) return
        this.pending.delete(id)
        rejectSend(new Error(`DevTools ${method} timed out after ${this.commandTimeoutMs}ms`))
      }, this.commandTimeoutMs)
      this.pending.set(id, { resolve: resolveSend, reject: rejectSend, timer, method })
      try {
        this.socket.send(JSON.stringify({ id, method, params }))
      } catch (error) {
        this.pending.delete(id)
        clearTimeout(timer)
        rejectSend(new Error(`DevTools ${method} could not be sent: ${error.message}`))
      }
    })
  }

  waitForEvent(method, timeoutMs = this.commandTimeoutMs) {
    let waiter
    const promise = new Promise((resolveEvent, rejectEvent) => {
      if (!this.open) {
        rejectEvent(new Error(`DevTools event ${method} cannot be awaited: socket is not open`))
        return
      }
      waiter = {
        method,
        resolve: resolveEvent,
        reject: rejectEvent,
        timer: setTimeout(() => {
          this.removeWaiter(waiter)
          rejectEvent(new Error(`DevTools event ${method} did not arrive within ${timeoutMs}ms`))
        }, timeoutMs)
      }
      let set = this.waiters.get(method)
      if (!set) {
        set = new Set()
        this.waiters.set(method, set)
      }
      set.add(waiter)
    })
    promise.cancel = () => {
      if (!waiter) return
      this.removeWaiter(waiter)
      clearTimeout(waiter.timer)
      waiter.resolve(undefined)
      waiter = null
    }
    return promise
  }

  removeWaiter(waiter) {
    const set = this.waiters.get(waiter.method)
    if (set) {
      set.delete(waiter)
      if (set.size === 0) this.waiters.delete(waiter.method)
    }
  }

  close() {
    const error = new Error('DevTools connection closed')
    this.rejectAll(error)
    this.open = false
    this.closed = true
    const socket = this.socket
    this.socket = null
    if (socket) {
      try {
        socket.onmessage = null
        socket.onclose = null
        socket.onerror = null
        socket.close?.()
      } catch { /* ignore */ }
    }
  }
}

export async function evaluateExpression(cdp, expression) {
  const result = await cdp.send('Runtime.evaluate', {
    expression,
    awaitPromise: true,
    returnByValue: true
  })
  if (result === null || typeof result !== 'object') {
    throw new Error('page script failed: empty DevTools result')
  }
  if (result.exceptionDetails) {
    const details = result.exceptionDetails
    const description = details.exception?.description || details.text || 'unknown error'
    throw new Error(`page script failed: ${String(description).slice(0, 300)}`)
  }
  return result.result?.value
}

export function assertPng(buffer, label) {
  if (!Buffer.isBuffer(buffer) || buffer.length < PNG_SIGNATURE.length ||
      !buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
    throw new Error(`Page.captureScreenshot returned an invalid PNG for ${label}`)
  }
}

export async function captureScreenshot(cdp, path, fullPage, { writeFile = writeFileSync } = {}) {
  // captureBeyondViewport grows the shot to the whole document; the fold shot
  // must leave it off, or both files carry the same picture.
  const shot = await cdp.send('Page.captureScreenshot', {
    format: 'png',
    captureBeyondViewport: fullPage,
    fromSurface: true
  })
  if (!shot || typeof shot.data !== 'string' || shot.data.length === 0) {
    throw new Error(`Page.captureScreenshot returned no image data for ${path}`)
  }
  const buffer = Buffer.from(shot.data, 'base64')
  assertPng(buffer, path)
  writeFile(path, buffer)
}

const defaultSleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms))

function recordConsole(consoleLines, type, text) {
  consoleLines.push(`${type}: ${text}`.slice(0, MAX_CONSOLE_LINE))
}

function exceptionsLine(text) {
  return `exception: ${text}`.slice(0, MAX_CONSOLE_LINE)
}

export async function captureCases({
  cdp,
  cases,
  url,
  outDir,
  prefix = '',
  settleMs = DEFAULT_SETTLE_MS,
  caseSettleMs = DEFAULT_CASE_SETTLE_MS,
  consoleLines = [],
  loadTimeoutMs = DEFAULT_TIMEOUT_MS,
  writeFile = writeFileSync,
  sleep = defaultSleep,
  evaluate = evaluateExpression,
  log = console.log
} = {}) {
  const results = []
  const failures = []
  for (const item of cases) {
    const { name } = item
    try {
      let loadWait = null
      if (typeof cdp.waitForEvent === 'function') {
        loadWait = cdp.waitForEvent('Page.loadEventFired', loadTimeoutMs)
        loadWait.catch(() => {})
      }
      let navigation
      try {
        navigation = await cdp.send('Page.navigate', { url })
        if (navigation?.errorText) {
          throw new Error(`navigation to ${url} failed: ${navigation.errorText}`)
        }
        if (loadWait) {
          try {
            await loadWait
          } catch (error) {
            consoleLines.push(`case ${name}: ${error.message}`)
          }
        }
      } finally {
        loadWait?.cancel?.()
      }
      await sleep(settleMs)
      let scriptError = null
      if (item.script) {
        try {
          await evaluate(cdp, item.script)
        } catch (error) {
          scriptError = error?.message || String(error)
          consoleLines.push(`case ${name}: page script failed: ${scriptError}`)
        }
        await sleep(item.settle ?? caseSettleMs)
      }
      const page = parsePageInfo(await evaluate(cdp, PAGE_INFO_EXPRESSION))
      await captureScreenshot(cdp, join(outDir, `${prefix}${name}.png`), true, { writeFile })
      await captureScreenshot(cdp, join(outDir, `${prefix}${name}-viewport.png`), false, { writeFile })
      if (scriptError) {
        const error = `page script failed: ${scriptError}`
        failures.push({ name, error })
        results.push({ name, page, error })
        continue
      }
      results.push({ name, page })
      log(`captured ${name}: ${JSON.stringify(page)}`)
    } catch (error) {
      const message = error?.message || String(error)
      failures.push({ name, error: message })
      results.push({ name, error: message })
      consoleLines.push(`case ${name}: ${message}`)
    }
  }
  return { results, failures }
}

function chromeArguments(profile) {
  return [
    '--headless=new',
    '--no-sandbox',
    '--disable-gpu',
    '--hide-scrollbars',
    '--disable-dev-shm-usage',
    '--no-first-run',
    '--disable-background-networking',
    '--disable-default-apps',
    '--disable-extensions',
    `--window-size=${WIDTH},${HEIGHT}`,
    '--remote-debugging-port=0',
    `--user-data-dir=${profile}`,
    'about:blank'
  ]
}

function readDevToolsPort(profile, readFile) {
  try {
    const raw = String(readFile(join(profile, 'DevToolsActivePort'), 'utf8'))
    const lines = raw.split(/\r?\n/)
    // Chrome writes the port on the first line and the browser path on the
    // second. Wait for both so a half-written file is never read as a port.
    if (lines.length < 2 || lines[1].trim() === '') return null
    const port = Number(lines[0].trim())
    if (Number.isInteger(port) && port > 0 && port < 65536) return port
  } catch { /* Chrome has not written it yet. */ }
  return null
}

async function fetchTargetList(fetchImpl, port) {
  const init = typeof AbortSignal?.timeout === 'function' ? { signal: AbortSignal.timeout(2000) } : {}
  const response = await fetchImpl(`http://127.0.0.1:${port}/json/list`, init)
  if (!response?.ok) return []
  const list = await response.json()
  return Array.isArray(list) ? list : []
}

function tail(text, limit = 4096) {
  return text.length > limit ? text.slice(-limit) : text
}

export async function runScreenshots(options = {}, deps = {}) {
  const {
    url,
    outDir = DEFAULT_OUT_DIR,
    prefix = '',
    cases = DEFAULT_CASES,
    settleMs = DEFAULT_SETTLE_MS,
    caseSettleMs = DEFAULT_CASE_SETTLE_MS,
    timeoutMs = DEFAULT_TIMEOUT_MS
  } = options
  const {
    env = process.env,
    platform = process.platform,
    findChromeImpl = findChrome,
    spawnProcess = spawn,
    fetchImpl = (target, init) => fetch(target, init),
    mkdtemp = (base) => mkdtempSync(base),
    removeProfile = (path) => rmSync(path, { recursive: true, force: true, maxRetries: 3, retryDelay: 50 }),
    readFile = readFileSync,
    writeFile = writeFileSync,
    mkdir = (path) => mkdirSync(path, { recursive: true }),
    WebSocketImpl = globalThis.WebSocket,
    CdpClientImpl = CdpClient,
    sleep = defaultSleep,
    now = () => Date.now(),
    startupTimeoutMs = 30000,
    loadTimeoutMs = timeoutMs,
    log = console.log
  } = deps

  const consoleLines = []
  const report = { url, cases: [], console: [] }
  let failure = null
  let outcome = null
  let outDirReady = false
  let profile = null
  let chrome = null
  let cdp = null
  try {
    mkdir(outDir)
    outDirReady = true
    const chromePath = findChromeImpl({ env, platform })
    profile = mkdtemp(join(tmpdir(), CHROME_PROFILE_PREFIX))
    chrome = spawnProcess(chromePath, chromeArguments(profile), { stdio: ['ignore', 'ignore', 'pipe'] })

    let spawnError = null
    let exitInfo = null
    let stderrTail = ''
    if (typeof chrome?.once === 'function') {
      chrome.once('error', (error) => {
        spawnError = error
      })
      chrome.once('exit', (code, signal) => {
        exitInfo = { code, signal }
      })
    }
    if (chrome?.stderr && typeof chrome.stderr.on === 'function') {
      chrome.stderr.on('data', (chunk) => {
        stderrTail = tail(`${stderrTail}${String(chunk)}`)
      })
      chrome.stderr.on('error', () => {})
    }

    const deadline = now() + startupTimeoutMs
    let port = null
    let target = null
    const chromeFailure = () => {
      if (spawnError) {
        return new Error(`Chrome failed to start: ${spawnError.message}${stderrTail.trim() ? `\n${stderrTail.trim()}` : ''}`)
      }
      if (exitInfo) {
        const code = exitInfo.code === null || exitInfo.code === undefined ? 'none' : exitInfo.code
        const signal = exitInfo.signal ? `, signal ${exitInfo.signal}` : ''
        return new Error(
          `Chrome exited before opening DevTools (code ${code}${signal})` +
          `${stderrTail.trim() ? `\n${stderrTail.trim()}` : ''}`
        )
      }
      return null
    }
    while (true) {
      const early = chromeFailure()
      if (early) throw early
      if (!port) port = readDevToolsPort(profile, readFile)
      if (port) {
        try {
          const list = await fetchTargetList(fetchImpl, port)
          target = list.find((entry) => (
            entry && entry.type === 'page' &&
            typeof entry.webSocketDebuggerUrl === 'string' && entry.webSocketDebuggerUrl !== ''
          )) || null
          if (target) break
        } catch { /* Chrome is still coming up. */ }
      }
      if (now() >= deadline) break
      await sleep(250)
    }
    const deadlineFailure = chromeFailure()
    if (deadlineFailure) throw deadlineFailure
    if (!target) {
      throw new Error(
        `Chrome never exposed a page target on its DevTools port within ${startupTimeoutMs}ms` +
        `${port ? ` (port ${port})` : ''}${stderrTail.trim() ? `\n${stderrTail.trim()}` : ''}`
      )
    }

    cdp = new CdpClientImpl({
      WebSocketImpl,
      commandTimeoutMs: timeoutMs,
      openTimeoutMs: timeoutMs,
      onConsole: (type, text) => recordConsole(consoleLines, type, text),
      onException: (text) => consoleLines.push(exceptionsLine(text)),
      onProtocolLine: (line) => consoleLines.push(line.slice(0, MAX_CONSOLE_LINE))
    })
    await cdp.connect(target.webSocketDebuggerUrl)
    await cdp.send('Runtime.enable')
    await cdp.send('Page.enable')
    await cdp.send('Emulation.setDeviceMetricsOverride', {
      width: WIDTH,
      height: HEIGHT,
      deviceScaleFactor: 1,
      mobile: false
    })

    const { results, failures } = await captureCases({
      cdp,
      cases,
      url,
      outDir,
      prefix,
      settleMs,
      caseSettleMs,
      consoleLines,
      loadTimeoutMs,
      writeFile,
      sleep,
      log
    })
    report.cases = results
    report.console = consoleLines.slice(-REPORT_CONSOLE_LINES)
    report.ok = failures.length === 0
    outcome = { report, failures }
  } catch (error) {
    failure = error instanceof Error ? error : new Error(String(error))
    report.error = failure.message
    report.ok = false
    outcome = { report, failures: [], error: failure }
  } finally {
    report.console = consoleLines.slice(-REPORT_CONSOLE_LINES)
    if (cdp) {
      try { cdp.close() } catch { /* ignore */ }
    }
    if (chrome) {
      try { chrome.kill?.('SIGKILL') } catch { /* ignore */ }
    }
    if (profile) {
      try { removeProfile(profile) } catch { /* best effort */ }
    }
    if (outDirReady) {
      try {
        writeFile(join(outDir, 'report.json'), `${JSON.stringify(report, null, 2)}\n`)
      } catch (writeError) {
        if (!failure) {
          failure = writeError instanceof Error ? writeError : new Error(String(writeError))
          report.error = failure.message
          report.ok = false
          outcome = { report, failures: [], error: failure }
        }
      }
    }
    if (failure) {
      failure.report = report
      failure.consoleLines = [...consoleLines]
    }
  }
  return outcome
}

export async function main(argv = process.argv.slice(2), deps = {}) {
  const {
    readFile = readFileSync,
    runScreenshotsImpl = runScreenshots,
    stdout = (text) => console.log(text),
    stderr = (text) => console.error(text),
    runDeps = {}
  } = deps
  if (argv.length === 1 && (argv[0] === '--help' || argv[0] === '-h')) {
    stdout(USAGE)
    return 0
  }
  let options
  try {
    options = parseArgs(argv)
  } catch (error) {
    stderr(`pr_screenshots: ${error.message}`)
    stderr(USAGE)
    return 2
  }
  let cases
  try {
    if (options.casesFile) {
      let text
      try {
        text = readFile(options.casesFile, 'utf8')
      } catch (error) {
        throw new Error(`cannot read cases file ${options.casesFile}: ${error.message}`)
      }
      cases = parseCases(String(text), { source: `cases file ${options.casesFile}` })
    } else {
      cases = DEFAULT_CASES.map((item) => ({ ...item }))
    }
  } catch (error) {
    stderr(`pr_screenshots failed: ${error.message}`)
    return 2
  }
  try {
    const outcome = await runScreenshotsImpl({
      url: options.url,
      outDir: options.outDir,
      prefix: options.prefix,
      cases,
      settleMs: options.settleMs,
      timeoutMs: options.timeoutMs
    }, runDeps)
    if (outcome.error) {
      stderr(`pr_screenshots failed: ${outcome.error.message}`)
      const lines = Array.isArray(outcome.error.consoleLines) ? outcome.error.consoleLines : []
      if (lines.length > 0) stderr(lines.slice(-20).join('\n'))
      return 1
    }
    if (outcome.failures.length > 0) {
      for (const item of outcome.failures) {
        stderr(`case ${item.name} failed: ${item.error}`)
      }
      return 1
    }
    return 0
  } catch (error) {
    stderr(`pr_screenshots failed: ${error.message}`)
    return 1
  }
}

export function isMainModule(metaUrl = import.meta.url, argv1 = process.argv[1]) {
  if (!argv1) return false
  try {
    return realpathSync(fileURLToPath(metaUrl)) === realpathSync(resolve(argv1))
  } catch {
    return resolve(fileURLToPath(metaUrl)) === resolve(argv1)
  }
}

if (isMainModule()) {
  const code = await main()
  if (code !== 0) process.exitCode = code
}
