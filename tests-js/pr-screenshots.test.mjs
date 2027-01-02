import { EventEmitter } from 'node:events'
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

import { afterEach, describe, expect, test, vi } from 'vitest'

import {
  assertPng,
  captureCases,
  captureScreenshot,
  CdpClient,
  DEFAULT_CASES,
  DEFAULT_SETTLE_MS,
  DEFAULT_TIMEOUT_MS,
  evaluateExpression,
  findChrome,
  main,
  MAX_CONSOLE_LINE,
  PAGE_INFO_EXPRESSION,
  parseArgs,
  parseCases,
  parseMilliseconds,
  parsePageInfo,
  runScreenshots,
  USAGE,
  UsageError,
  validateCaseName,
  validateOutputPath,
  validatePrefix
} from '../scripts/ci/pr_screenshots.mjs'

const URL = 'http://127.0.0.1:9120/webapp/'
const PNG_SIGNATURE = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PNG_BYTES = Buffer.concat([PNG_SIGNATURE, Buffer.from([1, 2, 3, 4])])
const PNG_BASE64 = PNG_BYTES.toString('base64')
const PAGE_JSON = JSON.stringify({ title: 'App', url: URL, height: 900, text: 'hello' })

const tempDirs = []

function makeTempDir(prefix = 'pr-shots-test-') {
  const directory = mkdtempSync(join(tmpdir(), prefix))
  tempDirs.push(directory)
  return directory
}

afterEach(() => {
  while (tempDirs.length > 0) rmSync(tempDirs.pop(), { recursive: true, force: true })
  vi.useRealTimers()
})

function makeSocketClass({ autoOpen = true, onSend } = {}) {
  return class FakeWebSocket {
    static instances = []

    constructor(url) {
      this.url = url
      this.sent = []
      this.closed = false
      this.onopen = null
      this.onmessage = null
      this.onclose = null
      this.onerror = null
      FakeWebSocket.instances.push(this)
      if (autoOpen) {
        queueMicrotask(() => {
          if (!this.closed) this.onopen?.({})
        })
      }
    }

    send(text) {
      const message = JSON.parse(text)
      this.sent.push(message)
      onSend?.(this, message)
    }

    close() {
      if (this.closed) return
      this.closed = true
      this.onclose?.({ code: 1000 })
    }
  }
}

function reply(socket, message, result = {}) {
  socket.onmessage?.({ data: JSON.stringify({ id: message.id, result }) })
}

function replyError(socket, message, error) {
  socket.onmessage?.({ data: JSON.stringify({ id: message.id, error }) })
}

function fakeCdp({
  navigateResult = {},
  scriptResult = true,
  pageResult = PAGE_JSON,
  screenshotResult,
  waitForEvent
} = {}) {
  const calls = []
  const cdp = {
    calls,
    async send(method, params = {}) {
      calls.push({ method, params })
      if (method === 'Page.navigate') {
        return typeof navigateResult === 'function' ? navigateResult(params, calls) : navigateResult
      }
      if (method === 'Runtime.evaluate') {
        if (params.expression === PAGE_INFO_EXPRESSION) {
          const value = typeof pageResult === 'function' ? pageResult(params, calls) : pageResult
          if (value && typeof value === 'object' && value.exceptionDetails) return value
          return { result: { value } }
        }
        const value = typeof scriptResult === 'function' ? scriptResult(params, calls) : scriptResult
        if (value && typeof value === 'object' && value.exceptionDetails) return value
        return { result: { value } }
      }
      if (method === 'Page.captureScreenshot') {
        const value = typeof screenshotResult === 'function' ? screenshotResult(params, calls) : screenshotResult
        return value ?? { data: PNG_BASE64 }
      }
      return {}
    }
  }
  if (waitForEvent) cdp.waitForEvent = waitForEvent
  return cdp
}

function writeRecorder() {
  const files = new Map()
  return {
    files,
    writeFile(path, data) {
      files.set(path, data)
    }
  }
}

describe('CLI argument parsing', () => {
  test('defaults and explicit values', () => {
    expect(parseArgs(['--url', URL])).toEqual({
      url: URL,
      outDir: 'shots',
      prefix: '',
      casesFile: '',
      settleMs: DEFAULT_SETTLE_MS,
      timeoutMs: DEFAULT_TIMEOUT_MS
    })
    expect(parseArgs([
      '--url', URL,
      '--out', 'out/dir',
      '--prefix', 'pr120-abcdef12-',
      '--settle', '250',
      '--timeout', '5000',
      '--cases', 'cases.json'
    ])).toEqual({
      url: URL,
      outDir: 'out/dir',
      prefix: 'pr120-abcdef12-',
      casesFile: 'cases.json',
      settleMs: 250,
      timeoutMs: 5000
    })
    expect(parseArgs(['--url', URL, '--settle', ''])).toMatchObject({ settleMs: 9000 })
    expect(parseArgs(['--url', URL, '--settle=0'])).toMatchObject({ settleMs: 0 })
    expect(parseArgs(['--url', URL, '--prefix='])).toMatchObject({ prefix: '' })
    expect(parseArgs([`--url=${URL}`, '--out=shots'])).toMatchObject({ url: URL, outDir: 'shots' })
  })

  test('rejects malformed arguments with a usage error', () => {
    const malformed = [
      [],
      ['--url'],
      ['--url', ''],
      ['--url', 'not a url'],
      ['--url', 'ftp://127.0.0.1/app/'],
      ['--url', 'javascript:alert(1)'],
      ['--url', '--out', 'shots'],
      ['--out', 'shots'],
      ['--url', URL, '--bogus'],
      ['--url', URL, '--url', URL],
      ['--url', URL, '--settle', '-1'],
      ['--url', URL, '--settle', 'abc'],
      ['--url', URL, '--settle', '1.5'],
      ['--url', URL, '--settle', '999999999999999999999999'],
      ['--url', URL, '--settle', '999999999'],
      ['--url', URL, '--timeout', '0'],
      ['--url', URL, '--timeout', 'abc'],
      ['--url', URL, '--cases', ''],
      ['--url', URL, '--prefix', '../escape'],
      ['--url', URL, '--prefix', 'a/b'],
      ['--url', URL, '--prefix', 'a\\b'],
      ['--url', URL, '--out', '   '],
      ['--url', URL, 'positional'],
      ['--url', URL, '--']
    ]
    for (const argv of malformed) {
      expect(() => parseArgs(argv), JSON.stringify(argv)).toThrow(UsageError)
    }
  })

  test('parseMilliseconds handles empty, zero, limits and junk', () => {
    expect(parseMilliseconds('', { fallback: 9000 })).toBe(9000)
    expect(parseMilliseconds(undefined, { fallback: 9000 })).toBe(9000)
    expect(parseMilliseconds('0')).toBe(0)
    expect(parseMilliseconds(' 42 ')).toBe(42)
    expect(() => parseMilliseconds('')).toThrow(UsageError)
    expect(() => parseMilliseconds('0', { allowZero: false })).toThrow(UsageError)
    expect(() => parseMilliseconds('1.5')).toThrow(UsageError)
    expect(() => parseMilliseconds('1e3')).toThrow(UsageError)
    expect(() => parseMilliseconds('Infinity')).toThrow(UsageError)
    expect(() => parseMilliseconds('3600001')).toThrow(UsageError)
  })

  test('prefix and output validators reject traversal and control bytes', () => {
    expect(validatePrefix('pr1-deadbeef-')).toBe('pr1-deadbeef-')
    expect(validatePrefix(undefined)).toBe('')
    for (const bad of ['..', '../x', 'a/b', 'a\\b', 'a\0b', 'a\nb']) {
      expect(() => validatePrefix(bad), JSON.stringify(bad)).toThrow(UsageError)
    }
    expect(() => validatePrefix('.hidden')).toThrow(UsageError)
    expect(validateOutputPath(undefined)).toBe('shots')
    for (const bad of ['', '   ', 'a\0b']) {
      expect(() => validateOutputPath(bad)).toThrow(UsageError)
    }
  })

  test('case name validator', () => {
    expect(validateCaseName('dark-ascend', 0)).toBe('dark-ascend')
    expect(validateCaseName('  spaced name  ', 0)).toBe('spaced name')
    expect(validateCaseName('a'.repeat(64), 0)).toHaveLength(64)
    for (const bad of ['', ' ', 'a'.repeat(65), '../x', 'x/y', '.hidden', '-dash', 'bad\nname', 42, null]) {
      expect(() => validateCaseName(bad, 2), JSON.stringify(bad)).toThrow(/case 3/)
    }
  })
})

describe('cases file parsing', () => {
  test('accepts a BOM, whitespace, named and unnamed cases', () => {
    const cases = parseCases(`\uFEFF ${JSON.stringify([
      { name: 'dark-ascend', script: 'window.x = 1', settle: 0 },
      { script: 'window.x = 2' },
      {}
    ])} `)
    expect(cases).toEqual([
      { name: 'dark-ascend', script: 'window.x = 1', settle: 0 },
      { name: 'case-2', script: 'window.x = 2', settle: null },
      { name: 'case-3', script: '', settle: null }
    ])
  })

  test('rejects every malformed shape with a message naming the case', () => {
    const bad = [
      ['', /empty/],
      ['   ', /empty/],
      ['{', /not valid JSON/],
      ['{}', /JSON array/],
      ['[]', /at least one case/],
      ['[null]', /case 1: must be an object/],
      ['[[]]', /case 1: must be an object/],
      ['["x"]', /case 1: must be an object/],
      ['[{"name":""}]', /case 1: name/],
      ['[{"name":"../evil"}]', /case 1: name/],
      ['[{"name":"a","extra":1}]', /unknown field\(s\): extra/],
      ['[{"name":"a","script":5}]', /script must be a string/],
      ['[{"name":"a","settle":-1}]', /settle must be/],
      ['[{"name":"a","settle":1.5}]', /settle must be/],
      ['[{"name":"a","settle":"100"}]', /settle must be/],
      ['[{"name":"a","settle":null}]', /settle must be/],
      ['[{"name":"a","settle":3600001}]', /at most/],
      ['[{"name":"Foo"},{"name":"foo"}]', /duplicates case 1/]
    ]
    for (const [text, pattern] of bad) {
      expect(() => parseCases(text), text).toThrow(pattern)
    }
  })

  test('stresses a large unique list', () => {
    const items = Array.from({ length: 400 }, (_, index) => ({
      name: `case-${index}`,
      script: index % 3 === 0 ? `window.n = ${index}` : '',
      settle: index % 2 === 0 ? index : undefined
    }))
    const parsed = parseCases(JSON.stringify(items))
    expect(parsed).toHaveLength(400)
    expect(new Set(parsed.map((item) => item.name)).size).toBe(400)
    expect(parsed[399]).toMatchObject({ name: 'case-399', settle: null })
  })
})

describe('Chrome discovery', () => {
  test('CHROME_PATH wins only when it is an executable file', () => {
    const root = makeTempDir()
    const executable = join(root, 'chrome')
    writeFileSync(executable, '')
    chmodSync(executable, 0o755)
    expect(findChrome({ env: { CHROME_PATH: executable } })).toBe(executable)
    expect(() => findChrome({ env: { CHROME_PATH: join(root, 'missing') } })).toThrow(/CHROME_PATH/)
    expect(() => findChrome({ env: { CHROME_PATH: root } })).toThrow(/CHROME_PATH/)
  })

  test('walks PATH in candidate order and skips non-executable files', () => {
    const first = makeTempDir()
    const second = makeTempDir()
    writeFileSync(join(first, 'chromium'), '')
    chmodSync(join(first, 'chromium'), 0o755)
    writeFileSync(join(second, 'google-chrome'), '')
    chmodSync(join(second, 'google-chrome'), 0o755)
    writeFileSync(join(second, 'google-chrome-stable'), '')
    expect(findChrome({
      env: { PATH: `${first}:${second}` },
      platform: 'linux'
    })).toBe(join(second, 'google-chrome'))
    expect(findChrome({
      env: { PATH: `${first}:${second}` },
      platform: 'linux',
      candidates: ['chromium']
    })).toBe(join(first, 'chromium'))
  })

  test('uses platform separators and extensions without shelling out', () => {
    const seen = []
    const found = findChrome({
      env: { PATH: '/one;/two' },
      platform: 'win32',
      isExecutable(path) {
        seen.push(path)
        return path === join('/two', 'chromium.exe')
      }
    })
    expect(found).toBe(join('/two', 'chromium.exe'))
    expect(seen).toContain(join('/one', 'google-chrome.exe'))
    expect(seen).toContain(join('/two', 'chromium.exe'))
  })

  test('falls back to the macOS application bundle paths and otherwise names the fix', () => {
    const app = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
    expect(findChrome({
      env: { PATH: '' },
      platform: 'darwin',
      isExecutable: (path) => path === app
    })).toBe(app)
    expect(() => findChrome({
      env: { PATH: '' },
      platform: 'linux',
      isExecutable: () => false
    })).toThrow(/CHROME_PATH/)
  })
})

describe('page info and PNG guards', () => {
  test('parsePageInfo normalises missing fields and bounds', () => {
    expect(parsePageInfo(PAGE_JSON)).toEqual({ title: 'App', url: URL, height: 900, text: 'hello' })
    expect(parsePageInfo('{}')).toEqual({ title: '', url: '', height: 0, text: '' })
    expect(parsePageInfo(JSON.stringify({ height: 'not a number', text: 'x'.repeat(900) }))).toMatchObject({
      height: 0,
      text: 'x'.repeat(600)
    })
    for (const bad of ['', 'not json', '[]', 'null', 42, null]) {
      expect(() => parsePageInfo(bad)).toThrow()
    }
  })

  test('assertPng accepts only a real PNG signature', () => {
    expect(() => assertPng(PNG_BYTES, 'shot.png')).not.toThrow()
    for (const bad of [Buffer.alloc(0), Buffer.from('not a png'), PNG_SIGNATURE.subarray(0, 4), 'text']) {
      expect(() => assertPng(bad, 'shot.png')).toThrow(/invalid PNG/)
    }
  })

  test('evaluateExpression reports exceptions and returns values', async () => {
    const calls = []
    const cdp = {
      async send(method, params) {
        calls.push({ method, params })
        if (params.expression === 'ok') return { result: { value: 7 } }
        if (params.expression === 'description') {
          return { exceptionDetails: { exception: { description: 'ReferenceError: x is not defined' } } }
        }
        if (params.expression === 'text') return { exceptionDetails: { text: 'Uncaught' } }
        if (params.expression === 'empty') return null
        return { result: {} }
      }
    }
    await expect(evaluateExpression(cdp, 'ok')).resolves.toBe(7)
    await expect(evaluateExpression(cdp, 'missing')).resolves.toBeUndefined()
    await expect(evaluateExpression(cdp, 'description')).rejects.toThrow(/ReferenceError/)
    await expect(evaluateExpression(cdp, 'text')).rejects.toThrow(/Uncaught/)
    await expect(evaluateExpression(cdp, 'empty')).rejects.toThrow(/empty DevTools result/)
    expect(calls[0]).toEqual({
      method: 'Runtime.evaluate',
      params: { expression: 'ok', awaitPromise: true, returnByValue: true }
    })
  })

  test('captureScreenshot validates image data and writes decoded PNG bytes', async () => {
    const writes = []
    const cdp = {
      async send(method, params) {
        expect(method).toBe('Page.captureScreenshot')
        if (params.captureBeyondViewport) return { data: PNG_BASE64 }
        return { data: PNG_BASE64 }
      }
    }
    await captureScreenshot(cdp, 'full.png', true, { writeFile: (path, data) => writes.push([path, data]) })
    expect(writes).toHaveLength(1)
    expect(writes[0][0]).toBe('full.png')
    expect(writes[0][1]).toEqual(PNG_BYTES)

    for (const result of [{}, { data: '' }, { data: 42 }, { data: 'not base64' }]) {
      const badCdp = { async send() { return result } }
      await expect(captureScreenshot(badCdp, 'bad.png', true, { writeFile() { throw new Error('must not write') } }))
        .rejects.toThrow(/Page.captureScreenshot|invalid PNG/)
    }
  })
})

describe('DevTools protocol client', () => {
  test('sends commands, resolves results and dispatches console and exception events', async () => {
    const consoleEvents = []
    const exceptionEvents = []
    const protocolLines = []
    const WebSocketImpl = makeSocketClass()
    const client = new CdpClient({
      WebSocketImpl,
      commandTimeoutMs: 200,
      onConsole: (type, text) => consoleEvents.push([type, text]),
      onException: (text) => exceptionEvents.push(text),
      onProtocolLine: (line) => protocolLines.push(line)
    })
    await client.connect('ws://fake/devtools')
    const socket = WebSocketImpl.instances[0]
    expect(socket.url).toBe('ws://fake/devtools')

    const pending = client.send('Runtime.evaluate', { expression: '1 + 1' })
    const sent = socket.sent.at(-1)
    expect(sent).toEqual({ id: 1, method: 'Runtime.evaluate', params: { expression: '1 + 1' } })
    reply(socket, sent, { result: { value: 2 } })
    await expect(pending).resolves.toEqual({ result: { value: 2 } })

    socket.onmessage?.({
      data: JSON.stringify({
        method: 'Runtime.consoleAPICalled',
        params: { type: 'warning', args: [{ value: 'a' }, { description: 'obj' }, { value: 3 }] }
      })
    })
    expect(consoleEvents.pop()).toEqual(['warning', 'a obj 3'])
    socket.onmessage?.({
      data: JSON.stringify({
        method: 'Runtime.consoleAPICalled',
        params: { type: 'log', args: [{ value: 'y'.repeat(400) }] }
      })
    })
    expect(consoleEvents.pop()[1]).toHaveLength(MAX_CONSOLE_LINE)
    socket.onmessage?.({
      data: JSON.stringify({
        method: 'Runtime.exceptionThrown',
        params: { exceptionDetails: { exception: { description: 'E'.repeat(400) } } }
      })
    })
    expect(exceptionEvents[0]).toHaveLength(MAX_CONSOLE_LINE)

    socket.onmessage?.({ data: 'not json' })
    expect(protocolLines.at(-1)).toMatch(/unreadable DevTools message/)
    socket.onmessage?.({ data: JSON.stringify({ id: 9999, result: {} }) })
    socket.onmessage?.({ data: JSON.stringify(null) })
    client.close()
    expect(socket.closed).toBe(true)
  })

  test('rejects CDP errors with the method and detail', async () => {
    const WebSocketImpl = makeSocketClass()
    const client = new CdpClient({ WebSocketImpl, commandTimeoutMs: 200 })
    await client.connect('ws://fake')
    const socket = WebSocketImpl.instances[0]
    const pending = client.send('Page.navigate', { url: URL })
    replyError(socket, socket.sent.at(-1), { code: -32000, message: 'Cannot navigate' })
    await expect(pending).rejects.toThrow(/DevTools Page\.navigate failed: Cannot navigate \(-32000\)/)
  })

  test('command timeout clears the pending entry and ignores a late answer', async () => {
    const WebSocketImpl = makeSocketClass()
    const client = new CdpClient({ WebSocketImpl, commandTimeoutMs: 20 })
    await client.connect('ws://fake')
    const socket = WebSocketImpl.instances[0]
    const pending = client.send('Runtime.evaluate', { expression: 'slow' })
    await expect(pending).rejects.toThrow(/timed out after 20ms/)
    expect(client.pending.size).toBe(0)
    const sent = socket.sent.at(-1)
    socket.onmessage?.({ data: JSON.stringify({ id: sent.id, result: { value: 'late' } }) })
    expect(client.pending.size).toBe(0)
  })

  test('socket close or error rejects every in-flight command', async () => {
    const WebSocketImpl = makeSocketClass()
    const client = new CdpClient({ WebSocketImpl, commandTimeoutMs: 500 })
    await client.connect('ws://fake')
    const socket = WebSocketImpl.instances[0]
    const first = client.send('A')
    const second = client.send('B')
    socket.onclose?.({ code: 1006 })
    await expect(first).rejects.toThrow(/closed \(code 1006\)/)
    await expect(second).rejects.toThrow(/closed \(code 1006\)/)
    expect(client.pending.size).toBe(0)
    await expect(client.send('C')).rejects.toThrow(/not open/)

    const WebSocketImpl2 = makeSocketClass()
    const client2 = new CdpClient({ WebSocketImpl: WebSocketImpl2, commandTimeoutMs: 500 })
    await client2.connect('ws://fake')
    const socket2 = WebSocketImpl2.instances[0]
    const pending = client2.send('C')
    socket2.onerror?.({ message: 'reset' })
    await expect(pending).rejects.toThrow(/socket error: reset/)
  })

  test('a throwing send rejects instead of leaking a pending command', async () => {
    const WebSocketImpl = makeSocketClass()
    const client = new CdpClient({ WebSocketImpl, commandTimeoutMs: 50 })
    await client.connect('ws://fake')
    const socket = WebSocketImpl.instances[0]
    socket.send = () => {
      throw new Error('write failed')
    }
    await expect(client.send('X')).rejects.toThrow(/could not be sent: write failed/)
    expect(client.pending.size).toBe(0)
  })

  test('connect rejects on socket error, early close and open timeout', async () => {
    class RejectingSocket {
      static mode = 'error'

      constructor() {
        queueMicrotask(() => {
          if (RejectingSocket.mode === 'error') this.onerror?.({ message: 'denied' })
          else if (RejectingSocket.mode === 'close') this.onclose?.({ code: 1006 })
        })
      }

      close() {}
    }
    RejectingSocket.mode = 'error'
    const errored = new CdpClient({ WebSocketImpl: RejectingSocket, commandTimeoutMs: 50 })
    await expect(errored.connect('ws://x')).rejects.toThrow(/failed to open: denied/)
    RejectingSocket.mode = 'close'
    const closed = new CdpClient({ WebSocketImpl: RejectingSocket, commandTimeoutMs: 50 })
    await expect(closed.connect('ws://x')).rejects.toThrow(/closed before open \(code 1006\)/)

    const silent = makeSocketClass({ autoOpen: false })
    const timedOut = new CdpClient({
      WebSocketImpl: silent,
      commandTimeoutMs: 500,
      openTimeoutMs: 20
    })
    await expect(timedOut.connect('ws://x')).rejects.toThrow(/did not open within 20ms/)
    await expect(new CdpClient({ WebSocketImpl: null }).connect('ws://x')).rejects.toThrow(/no WebSocket/)
  })

  test('waitForEvent resolves once, times out, cancels and rejects when closed', async () => {
    const WebSocketImpl = makeSocketClass()
    const client = new CdpClient({ WebSocketImpl, commandTimeoutMs: 500 })
    await client.connect('ws://fake')
    const socket = WebSocketImpl.instances[0]
    const loaded = client.waitForEvent('Page.loadEventFired', 100)
    socket.onmessage?.({
      data: JSON.stringify({ method: 'Page.loadEventFired', params: { timestamp: 12 } })
    })
    await expect(loaded).resolves.toEqual({ timestamp: 12 })
    expect(client.waiters.size).toBe(0)

    const timed = client.waitForEvent('Page.loadEventFired', 15)
    await expect(timed).rejects.toThrow(/did not arrive within 15ms/)

    const cancelled = client.waitForEvent('Page.loadEventFired', 500)
    cancelled.cancel()
    await expect(cancelled).resolves.toBeUndefined()
    expect(client.waiters.size).toBe(0)

    client.close()
    await expect(client.waitForEvent('X', 50)).rejects.toThrow(/not open/)
  })

  test('stresses 500 concurrent commands answered out of order', async () => {
    const WebSocketImpl = makeSocketClass()
    const client = new CdpClient({ WebSocketImpl, commandTimeoutMs: 2000 })
    await client.connect('ws://fake')
    const socket = WebSocketImpl.instances[0]
    const promises = []
    for (let index = 0; index < 500; index += 1) {
      promises.push(client.send(`method-${index}`, { index }))
    }
    const sent = [...socket.sent]
    expect(new Set(sent.map((message) => message.id)).size).toBe(500)
    for (const message of sent.reverse()) {
      reply(socket, message, { index: message.params.index })
    }
    const results = await Promise.all(promises)
    expect(results).toHaveLength(500)
    for (let index = 0; index < 500; index += 1) {
      expect(results[index]).toEqual({ index })
    }
    expect(client.pending.size).toBe(0)
    client.close()
  })

  test('stresses mixed concurrent success, CDP errors and timeouts', async () => {
    const WebSocketImpl = makeSocketClass()
    const client = new CdpClient({ WebSocketImpl, commandTimeoutMs: 30 })
    await client.connect('ws://fake')
    const socket = WebSocketImpl.instances[0]
    const promises = []
    for (let index = 0; index < 120; index += 1) {
      promises.push(client.send(`m-${index}`, { index }))
    }
    const sent = socket.sent
    for (const message of sent) {
      const index = message.params.index
      if (index % 4 === 0) continue
      if (index % 4 === 1) replyError(socket, message, { code: -1, message: `bad ${index}` })
      else reply(socket, message, { index })
    }
    const settled = await Promise.allSettled(promises)
    expect(settled.filter((item) => item.status === 'fulfilled')).toHaveLength(60)
    expect(settled.filter((item) => item.status === 'rejected')).toHaveLength(60)
    expect(client.pending.size).toBe(0)
  })
})

describe('captureCases', () => {
  test('navigates, runs the script, captures both shots and records the page', async () => {
    const cdp = fakeCdp()
    const recorder = writeRecorder()
    const sleeps = []
    const logs = []
    const consoleLines = []
    const outcome = await captureCases({
      cdp,
      cases: [{ name: 'dark-ascend', script: 'window.theme = "dark"', settle: 40 }],
      url: URL,
      outDir: 'shots/out',
      prefix: 'pr120-abcdef12-',
      settleMs: 10,
      consoleLines,
      writeFile: recorder.writeFile,
      sleep: async (ms) => { sleeps.push(ms) },
      log: (line) => logs.push(line)
    })
    expect(outcome.failures).toEqual([])
    expect(outcome.results).toEqual([
      { name: 'dark-ascend', page: { title: 'App', url: URL, height: 900, text: 'hello' } }
    ])
    expect(sleeps).toEqual([10, 40])
    expect([...recorder.files.keys()].sort()).toEqual([
      join('shots/out', 'pr120-abcdef12-dark-ascend-viewport.png'),
      join('shots/out', 'pr120-abcdef12-dark-ascend.png')
    ])
    expect(logs[0]).toMatch(/captured dark-ascend/)
    expect(consoleLines).toEqual([])
    const methods = cdp.calls.map((call) => call.method)
    expect(methods).toEqual([
      'Page.navigate',
      'Runtime.evaluate',
      'Runtime.evaluate',
      'Page.captureScreenshot',
      'Page.captureScreenshot'
    ])
    expect(cdp.calls[3].params.captureBeyondViewport).toBe(true)
    expect(cdp.calls[4].params.captureBeyondViewport).toBe(false)
    expect(cdp.calls[2].params.expression).toBe(PAGE_INFO_EXPRESSION)
  })

  test('uses the default case settle only when a script runs', async () => {
    const cdp = fakeCdp()
    const recorder = writeRecorder()
    const sleeps = []
    await captureCases({
      cdp,
      cases: [
        { name: 'plain', script: '', settle: null },
        { name: 'scripted', script: '1', settle: null }
      ],
      url: URL,
      outDir: 'out',
      settleMs: 5,
      caseSettleMs: 25,
      writeFile: recorder.writeFile,
      sleep: async (ms) => { sleeps.push(ms) },
      log: () => {}
    })
    expect(sleeps).toEqual([5, 5, 25])
    expect(recorder.files.size).toBe(4)
  })

  test('waits for the load event, cancels it on navigation failure and logs a timeout', async () => {
    const cancelled = vi.fn()
    const waitForEvent = vi.fn(() => {
      const promise = Promise.resolve({})
      promise.cancel = cancelled
      return promise
    })
    const cdp = fakeCdp({ waitForEvent })
    const recorder = writeRecorder()
    await captureCases({
      cdp,
      cases: [{ name: 'ok', script: '', settle: null }],
      url: URL,
      outDir: 'out',
      settleMs: 0,
      caseSettleMs: 0,
      writeFile: recorder.writeFile,
      sleep: async () => {},
      log: () => {}
    })
    expect(waitForEvent).toHaveBeenCalledWith('Page.loadEventFired', DEFAULT_TIMEOUT_MS)
    expect(cancelled).toHaveBeenCalledTimes(1)

    const cancelOnFailure = vi.fn()
    const failingCdp = fakeCdp({
      navigateResult: { errorText: 'net::ERR_CONNECTION_REFUSED' },
      waitForEvent: () => {
        const promise = new Promise(() => {})
        promise.cancel = cancelOnFailure
        return promise
      }
    })
    const outcome = await captureCases({
      cdp: failingCdp,
      cases: [{ name: 'down', script: '', settle: null }],
      url: URL,
      outDir: 'out',
      settleMs: 0,
      caseSettleMs: 0,
      writeFile: writeRecorder().writeFile,
      sleep: async () => {},
      log: () => {}
    })
    expect(cancelOnFailure).toHaveBeenCalledTimes(1)
    expect(outcome.failures[0].error).toMatch(/net::ERR_CONNECTION_REFUSED/)
    expect(outcome.results[0]).toEqual({ name: 'down', error: 'navigation to http://127.0.0.1:9120/webapp/ failed: net::ERR_CONNECTION_REFUSED' })

    const consoleLines = []
    const slowLoad = fakeCdp({
      waitForEvent: () => Promise.reject(new Error('DevTools event Page.loadEventFired did not arrive within 30ms'))
    })
    const slowOutcome = await captureCases({
      cdp: slowLoad,
      cases: [{ name: 'slow', script: '', settle: null }],
      url: URL,
      outDir: 'out',
      settleMs: 0,
      caseSettleMs: 0,
      consoleLines,
      writeFile: writeRecorder().writeFile,
      sleep: async () => {},
      log: () => {}
    })
    expect(slowOutcome.failures).toEqual([])
    expect(consoleLines[0]).toMatch(/did not arrive/)
  })

  test('one failing case does not stop the remaining cases', async () => {
    let pageCalls = 0
    const cdp = fakeCdp({
      pageResult: () => {
        pageCalls += 1
        return pageCalls === 1 ? 'not json' : PAGE_JSON
      },
      navigateResult: (params, calls) => {
        const navigates = calls.filter((call) => call.method === 'Page.navigate').length
        return navigates === 2 ? { errorText: 'net::ERR_NAME_NOT_RESOLVED' } : {}
      }
    })
    const recorder = writeRecorder()
    const consoleLines = []
    const outcome = await captureCases({
      cdp,
      cases: [
        { name: 'bad-page', script: '', settle: null },
        { name: 'bad-nav', script: '', settle: null },
        { name: 'good', script: '', settle: null }
      ],
      url: URL,
      outDir: 'out',
      settleMs: 0,
      caseSettleMs: 0,
      consoleLines,
      writeFile: recorder.writeFile,
      sleep: async () => {},
      log: () => {}
    })
    expect(outcome.results).toHaveLength(3)
    expect(outcome.failures.map((item) => item.name)).toEqual(['bad-page', 'bad-nav'])
    expect(outcome.results[2]).toMatchObject({ name: 'good' })
    expect(outcome.results[2].error).toBeUndefined()
    expect([...recorder.files.keys()]).toEqual([
      join('out', 'good.png'),
      join('out', 'good-viewport.png')
    ])
    expect(consoleLines.join('\n')).toMatch(/bad-page/)
    expect(consoleLines.join('\n')).toMatch(/bad-nav/)
  })

  test('a failing page script marks the case failed while still saving its shots', async () => {
    const cdp = fakeCdp({
      scriptResult: { exceptionDetails: { exception: { description: 'TypeError: boom' } } }
    })
    const recorder = writeRecorder()
    const consoleLines = []
    const logs = []
    const outcome = await captureCases({
      cdp,
      cases: [{ name: 'broken-script', script: 'boom()', settle: null }],
      url: URL,
      outDir: 'out',
      settleMs: 0,
      caseSettleMs: 0,
      consoleLines,
      writeFile: recorder.writeFile,
      sleep: async () => {},
      log: (line) => logs.push(line)
    })
    expect(outcome.failures).toEqual([
      { name: 'broken-script', error: 'page script failed: page script failed: TypeError: boom' }
    ])
    expect(outcome.results[0].page).toMatchObject({ title: 'App' })
    expect(outcome.results[0].error).toMatch(/TypeError: boom/)
    expect(recorder.files.size).toBe(2)
    expect(logs).toEqual([])
    expect(consoleLines[0]).toMatch(/broken-script: page script failed/)
  })

  test('screenshot failures are contained and retain no bad file', async () => {
    const cdp = fakeCdp({
      screenshotResult: (params, calls) => {
        const shots = calls.filter((call) => call.method === 'Page.captureScreenshot').length
        return shots === 1 ? { data: '' } : { data: PNG_BASE64 }
      }
    })
    const recorder = writeRecorder()
    const outcome = await captureCases({
      cdp,
      cases: [
        { name: 'first', script: '', settle: null },
        { name: 'second', script: '', settle: null }
      ],
      url: URL,
      outDir: 'out',
      settleMs: 0,
      caseSettleMs: 0,
      writeFile: recorder.writeFile,
      sleep: async () => {},
      log: () => {}
    })
    expect(outcome.failures).toHaveLength(1)
    expect(outcome.failures[0].error).toMatch(/no image data/)
    expect(outcome.results[1]).toMatchObject({ name: 'second' })
    expect(outcome.results[1].error).toBeUndefined()
    expect([...recorder.files.keys()]).toEqual([
      join('out', 'second.png'),
      join('out', 'second-viewport.png')
    ])
  })

  test('stresses 200 mixed cases and bounds the console history', async () => {
    let pageIndex = 0
    const cdp = fakeCdp({
      navigateResult: (params, calls) => {
        const navigates = calls.filter((call) => call.method === 'Page.navigate').length
        return navigates % 25 === 0 ? { errorText: `failure ${navigates}` } : {}
      },
      pageResult: () => {
        pageIndex += 1
        return JSON.stringify({ title: `page ${pageIndex}`, url: URL, height: 1000, text: 'x' })
      }
    })
    const cases = Array.from({ length: 200 }, (_, index) => ({
      name: `case-${index}`,
      script: index % 2 === 0 ? `window.n = ${index}` : '',
      settle: null
    }))
    const recorder = writeRecorder()
    const sleeps = []
    const consoleLines = []
    const outcome = await captureCases({
      cdp,
      cases,
      url: URL,
      outDir: 'out',
      prefix: 'p-',
      settleMs: 1,
      caseSettleMs: 2,
      consoleLines,
      writeFile: recorder.writeFile,
      sleep: async (ms) => { sleeps.push(ms) },
      log: () => {}
    })
    expect(outcome.results).toHaveLength(200)
    expect(outcome.failures).toHaveLength(8)
    expect(recorder.files.size).toBe((200 - 8) * 2)
    expect(consoleLines).toHaveLength(8)
    const failedIndexes = new Set(Array.from({ length: 8 }, (_, index) => (index + 1) * 25 - 1))
    const successfulScriptCases = cases.filter((item, index) => item.script && !failedIndexes.has(index)).length
    expect(sleeps.filter((ms) => ms === 1)).toHaveLength(200 - 8)
    expect(sleeps.filter((ms) => ms === 2)).toHaveLength(successfulScriptCases)
  })
})

function makeFakeChild() {
  const child = new EventEmitter()
  child.stderr = new EventEmitter()
  child.pid = 4242
  child.kill = vi.fn(() => true)
  return child
}

function makeIntegrationSocketClass() {
  class IntegrationSocket {
    static instances = []

    constructor(url) {
      this.url = url
      this.sent = []
      this.closed = false
      this.onopen = null
      this.onmessage = null
      this.onclose = null
      this.onerror = null
      IntegrationSocket.instances.push(this)
      queueMicrotask(() => {
        if (!this.closed) this.onopen?.({})
      })
    }

    send(raw) {
      const message = JSON.parse(raw)
      this.sent.push(message)
      queueMicrotask(() => {
        const respond = (result = {}) => {
          this.onmessage?.({ data: JSON.stringify({ id: message.id, result }) })
        }
        if (message.method === 'Page.navigate') {
          this.onmessage?.({ data: JSON.stringify({ method: 'Page.loadEventFired', params: {} }) })
          respond({})
          return
        }
        if (message.method === 'Runtime.evaluate') {
          if (message.params.expression === PAGE_INFO_EXPRESSION) {
            respond({ result: { value: PAGE_JSON } })
          } else {
            respond({ result: { value: true } })
          }
          return
        }
        if (message.method === 'Page.captureScreenshot') {
          respond({ data: PNG_BASE64 })
          return
        }
        respond({})
      })
    }

    close() {
      if (this.closed) return
      this.closed = true
      this.onclose?.({ code: 1000 })
    }
  }
  return IntegrationSocket
}

function spawnWritingPort({ onSpawn } = {}) {
  const spawned = []
  const spawnProcess = (chromePath, args, options) => {
    const child = makeFakeChild()
    spawned.push({ chromePath, args, options, child })
    const profileArg = args.find((arg) => arg.startsWith('--user-data-dir='))
    const profile = profileArg ? profileArg.slice('--user-data-dir='.length) : null
    writeFileSync(join(profile, 'DevToolsActivePort'), '9222\n/devtools/browser/fake\n')
    onSpawn?.(child, profile, args)
    return child
  }
  return { spawnProcess, spawned }
}

function runOptions(outDir, cases = [{ name: 'one', script: '', settle: null }]) {
  return {
    url: URL,
    outDir,
    prefix: 'pr120-abcdef12-',
    cases,
    settleMs: 0,
    caseSettleMs: 0,
    timeoutMs: 200
  }
}

describe('runScreenshots lifecycle', () => {
  test('starts headless Chrome on an ephemeral port, captures, reports and cleans up', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const profiles = []
    const WebSocketImpl = makeIntegrationSocketClass()
    const { spawnProcess, spawned } = spawnWritingPort()
    const fetchCalls = []
    const outcome = await runScreenshots(runOptions(outDir), {
      env: { CHROME_PATH: '/usr/bin/google-chrome' },
      findChromeImpl: () => '/usr/bin/google-chrome',
      spawnProcess,
      fetchImpl: async (target) => {
        fetchCalls.push(target)
        return { ok: true, json: async () => [{ type: 'other' }, { type: 'page', webSocketDebuggerUrl: 'ws://fake' }] }
      },
      mkdtemp: (_base) => {
        const directory = mkdtempSync(join(root, 'profile-'))
        profiles.push(directory)
        return directory
      },
      WebSocketImpl,
      sleep: async () => {},
      log: () => {}
    })
    expect(outcome.error).toBeUndefined()
    expect(outcome.failures).toEqual([])
    expect(outcome.report.ok).toBe(true)
    expect(outcome.report.cases).toHaveLength(1)
    expect(outcome.report.cases[0].page).toEqual({ title: 'App', url: URL, height: 900, text: 'hello' })
    expect(spawned).toHaveLength(1)
    expect(spawned[0].chromePath).toBe('/usr/bin/google-chrome')
    expect(spawned[0].args).toContain('--headless=new')
    expect(spawned[0].args).toContain('--remote-debugging-port=0')
    expect(spawned[0].args).toContain('--window-size=1440,900')
    expect(spawned[0].args).toContain(`--user-data-dir=${profiles[0]}`)
    expect(spawned[0].options).toEqual({ stdio: ['ignore', 'ignore', 'pipe'] })
    expect(spawned[0].child.kill).toHaveBeenCalledWith('SIGKILL')
    expect(WebSocketImpl.instances[0].url).toBe('ws://fake')
    expect(fetchCalls[0]).toBe('http://127.0.0.1:9222/json/list')
    expect(existsSync(join(outDir, 'pr120-abcdef12-one.png'))).toBe(true)
    expect(existsSync(join(outDir, 'pr120-abcdef12-one-viewport.png'))).toBe(true)
    const report = JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf8'))
    expect(report).toMatchObject({ url: URL, ok: true })
    expect(report.cases).toHaveLength(1)
    expect(existsSync(profiles[0])).toBe(false)
    const methods = WebSocketImpl.instances[0].sent.map((message) => message.method)
    expect(methods.slice(0, 4)).toEqual([
      'Runtime.enable',
      'Page.enable',
      'Emulation.setDeviceMetricsOverride',
      'Page.navigate'
    ])
  })

  test('retries an unavailable DevTools target list until a page appears', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const { spawnProcess, spawned } = spawnWritingPort()
    let call = 0
    const outcome = await runScreenshots(runOptions(outDir), {
      findChromeImpl: () => '/usr/bin/chrome',
      spawnProcess,
      fetchImpl: async () => {
        call += 1
        if (call === 1) throw new Error('ECONNREFUSED')
        if (call === 2) return { ok: false, json: async () => [] }
        if (call === 3) return { ok: true, json: async () => [{ type: 'worker' }] }
        return { ok: true, json: async () => [{ type: 'page', webSocketDebuggerUrl: 'ws://fake' }] }
      },
      mkdtemp: (_base) => mkdtempSync(join(root, 'profile-')),
      WebSocketImpl: makeIntegrationSocketClass(),
      sleep: async () => {},
      log: () => {}
    })
    expect(outcome.error).toBeUndefined()
    expect(call).toBe(4)
    expect(spawned[0].child.kill).toHaveBeenCalled()
  })

  test('waits for the complete DevToolsActivePort file before dialing the port', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const WebSocketImpl = makeIntegrationSocketClass()
    const outcome = await runScreenshots(runOptions(outDir), {
      findChromeImpl: () => '/usr/bin/chrome',
      spawnProcess: (chromePath, args) => {
        const child = makeFakeChild()
        const profileArg = args.find((arg) => arg.startsWith('--user-data-dir='))
        const profile = profileArg.slice('--user-data-dir='.length)
        writeFileSync(join(profile, 'DevToolsActivePort'), '9222\n')
        setTimeout(() => writeFileSync(join(profile, 'DevToolsActivePort'), '9222\n/devtools/browser/fake\n'), 5)
        return child
      },
      fetchImpl: async () => ({ ok: true, json: async () => [{ type: 'page', webSocketDebuggerUrl: 'ws://fake' }] }),
      mkdtemp: () => mkdtempSync(join(root, 'profile-')),
      WebSocketImpl,
      startupTimeoutMs: 500,
      sleep: () => new Promise((resolveSleep) => setTimeout(resolveSleep, 2)),
      log: () => {}
    })
    expect(outcome.error).toBeUndefined()
    expect(outcome.report.ok).toBe(true)
    expect(WebSocketImpl.instances[0].url).toBe('ws://fake')
  })

  test('a spawn error fails fast with the message and still writes a report', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const spawned = []
    const outcome = await runScreenshots(runOptions(outDir), {
      findChromeImpl: () => '/missing/chrome',
      spawnProcess: () => {
        const child = makeFakeChild()
        spawned.push(child)
        queueMicrotask(() => child.emit('error', Object.assign(new Error('spawn ENOENT'), { code: 'ENOENT' })))
        return child
      },
      mkdtemp: (_base) => mkdtempSync(join(root, 'profile-')),
      WebSocketImpl: makeIntegrationSocketClass(),
      sleep: async () => {},
      log: () => {}
    })
    expect(outcome.error.message).toMatch(/Chrome failed to start: spawn ENOENT/)
    expect(outcome.report.ok).toBe(false)
    expect(outcome.report.error).toMatch(/Chrome failed to start/)
    expect(spawned[0].kill).toHaveBeenCalledWith('SIGKILL')
    const report = JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf8'))
    expect(report.error).toMatch(/Chrome failed to start/)
  })

  test('an early Chrome exit reports the code and the stderr tail', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const outcome = await runScreenshots(runOptions(outDir), {
      findChromeImpl: () => '/usr/bin/chrome',
      spawnProcess: () => {
        const child = makeFakeChild()
        queueMicrotask(() => {
          child.stderr.emit('data', Buffer.from('cannot open display\nsecond line\n'))
          child.emit('exit', 1, null)
        })
        return child
      },
      mkdtemp: (_base) => mkdtempSync(join(root, 'profile-')),
      WebSocketImpl: makeIntegrationSocketClass(),
      sleep: async () => {},
      log: () => {}
    })
    expect(outcome.error.message).toMatch(/Chrome exited before opening DevTools \(code 1\)/)
    expect(outcome.error.message).toMatch(/cannot open display/)
    expect(outcome.error.message).toMatch(/second line/)
  })

  test('startup times out with the port it was watching', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const { spawnProcess, spawned } = spawnWritingPort()
    let fetches = 0
    const outcome = await runScreenshots(runOptions(outDir), {
      findChromeImpl: () => '/usr/bin/chrome',
      spawnProcess,
      fetchImpl: async () => {
        fetches += 1
        return { ok: true, json: async () => [{ type: 'worker' }] }
      },
      mkdtemp: (_base) => mkdtempSync(join(root, 'profile-')),
      WebSocketImpl: makeIntegrationSocketClass(),
      startupTimeoutMs: 40,
      sleep: () => new Promise((resolveSleep) => setTimeout(resolveSleep, 5)),
      log: () => {}
    })
    expect(outcome.error.message).toMatch(/never exposed a page target/)
    expect(outcome.error.message).toMatch(/port 9222/)
    expect(fetches).toBeGreaterThan(1)
    expect(spawned[0].child.kill).toHaveBeenCalled()
  })

  test('a missing Chrome executable writes an error report without starting anything', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const spawnProcess = vi.fn()
    const outcome = await runScreenshots(runOptions(outDir), {
      findChromeImpl: () => {
        throw new Error('no Chrome found; set CHROME_PATH')
      },
      spawnProcess,
      sleep: async () => {},
      log: () => {}
    })
    expect(spawnProcess).not.toHaveBeenCalled()
    expect(outcome.error.message).toMatch(/no Chrome found/)
    expect(JSON.parse(readFileSync(join(outDir, 'report.json'), 'utf8')).error).toMatch(/no Chrome found/)
  })

  test('a CDP command timeout becomes a failed case, not a hung run', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const { spawnProcess, spawned } = spawnWritingPort()
    class SilentCaptureSocket extends makeIntegrationSocketClass() {
      send(raw) {
        const message = JSON.parse(raw)
        this.sent.push(message)
        if (message.method === 'Page.captureScreenshot') return
        super.send(raw)
      }
    }
    const outcome = await runScreenshots(runOptions(outDir), {
      findChromeImpl: () => '/usr/bin/chrome',
      spawnProcess,
      fetchImpl: async () => ({ ok: true, json: async () => [{ type: 'page', webSocketDebuggerUrl: 'ws://fake' }] }),
      mkdtemp: (_base) => mkdtempSync(join(root, 'profile-')),
      WebSocketImpl: SilentCaptureSocket,
      sleep: async () => {},
      log: () => {}
    })
    expect(outcome.error).toBeUndefined()
    expect(outcome.failures).toHaveLength(1)
    expect(outcome.failures[0].error).toMatch(/Page\.captureScreenshot timed out/)
    expect(outcome.report.ok).toBe(false)
    expect(spawned[0].child.kill).toHaveBeenCalled()
  })

  test('a report write failure is returned as an error', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const { spawnProcess } = spawnWritingPort()
    const outcome = await runScreenshots(runOptions(outDir), {
      findChromeImpl: () => '/usr/bin/chrome',
      spawnProcess,
      fetchImpl: async () => ({ ok: true, json: async () => [{ type: 'page', webSocketDebuggerUrl: 'ws://fake' }] }),
      mkdtemp: (_base) => mkdtempSync(join(root, 'profile-')),
      WebSocketImpl: makeIntegrationSocketClass(),
      writeFile: (path, data) => {
        if (String(path).endsWith('report.json')) throw new Error('disk full')
        writeFileSync(path, data)
      },
      sleep: async () => {},
      log: () => {}
    })
    expect(outcome.error.message).toBe('disk full')
    expect(outcome.report.error).toBe('disk full')
  })

  test('a cleanup failure does not turn a good capture into a failure', async () => {
    const root = makeTempDir()
    const outDir = join(root, 'shots')
    const { spawnProcess, spawned } = spawnWritingPort()
    const outcome = await runScreenshots(runOptions(outDir), {
      findChromeImpl: () => '/usr/bin/chrome',
      spawnProcess,
      fetchImpl: async () => ({ ok: true, json: async () => [{ type: 'page', webSocketDebuggerUrl: 'ws://fake' }] }),
      mkdtemp: (_base) => mkdtempSync(join(root, 'profile-')),
      removeProfile: () => {
        throw new Error('busy')
      },
      WebSocketImpl: makeIntegrationSocketClass(),
      sleep: async () => {},
      log: () => {}
    })
    expect(outcome.error).toBeUndefined()
    expect(outcome.report.ok).toBe(true)
    expect(spawned[0].child.kill).toHaveBeenCalled()
  })
})

describe('main CLI', () => {
  test('prints usage for --help and returns 0', async () => {
    const stdout = []
    const stderr = []
    expect(await main(['--help'], { stdout: (line) => stdout.push(line), stderr: (line) => stderr.push(line) })).toBe(0)
    expect(stdout).toEqual([USAGE])
    expect(stderr).toEqual([])
  })

  test('returns 2 with usage on bad arguments', async () => {
    const stdout = []
    const stderr = []
    expect(await main([], { stdout: (line) => stdout.push(line), stderr: (line) => stderr.push(line) })).toBe(2)
    expect(stdout).toEqual([])
    expect(stderr[0]).toMatch(/--url is required/)
    expect(stderr[1]).toBe(USAGE)
  })

  test('returns 2 for an unreadable or malformed cases file', async () => {
    const root = makeTempDir()
    const missing = join(root, 'missing.json')
    const stderr = []
    expect(await main(['--url', URL, '--cases', missing], {
      stderr: (line) => stderr.push(line),
      stdout: () => {}
    })).toBe(2)
    expect(stderr[0]).toMatch(/cannot read cases file/)

    const broken = join(root, 'broken.json')
    writeFileSync(broken, '{"not":"a list"}')
    stderr.length = 0
    expect(await main(['--url', URL, '--cases', broken], {
      stderr: (line) => stderr.push(line),
      stdout: () => {}
    })).toBe(2)
    expect(stderr[0]).toMatch(/cases file .*expected a JSON array/)
  })

  test('passes parsed options and default cases to the runner', async () => {
    let received = null
    const code = await main(['--url', URL, '--out', 'shots/x', '--prefix', 'p-', '--settle', '15'], {
      runScreenshotsImpl: async (options) => {
        received = options
        return { report: { ok: true }, failures: [] }
      },
      stdout: () => {},
      stderr: () => {}
    })
    expect(code).toBe(0)
    expect(received).toMatchObject({
      url: URL,
      outDir: 'shots/x',
      prefix: 'p-',
      settleMs: 15
    })
    expect(received.cases).toEqual([{ name: 'default', script: '', settle: null }])
    expect(received.cases).not.toBe(DEFAULT_CASES)
  })

  test('reads and validates the cases file before running', async () => {
    const root = makeTempDir()
    const casesPath = join(root, 'cases.json')
    writeFileSync(casesPath, '\uFEFF[{"name":"dark","script":"go()"}]')
    let received = null
    const code = await main(['--url', URL, '--cases', casesPath], {
      runScreenshotsImpl: async (options) => {
        received = options
        return { report: { ok: true }, failures: [] }
      },
      stdout: () => {},
      stderr: () => {}
    })
    expect(code).toBe(0)
    expect(received.cases).toEqual([{ name: 'dark', script: 'go()', settle: null }])
  })

  test('returns 1 for failed cases, fatal errors and prints the console tail', async () => {
    const stderr = []
    const failed = await main(['--url', URL], {
      runScreenshotsImpl: async () => ({
        report: { ok: false },
        failures: [{ name: 'dark', error: 'boom' }]
      }),
      stdout: () => {},
      stderr: (line) => stderr.push(line)
    })
    expect(failed).toBe(1)
    expect(stderr[0]).toBe('case dark failed: boom')

    stderr.length = 0
    const error = Object.assign(new Error('Chrome died'), {
      consoleLines: ['exception: noisy', 'case dark: boom']
    })
    const fatal = await main(['--url', URL], {
      runScreenshotsImpl: async () => ({ report: { ok: false }, failures: [], error }),
      stdout: () => {},
      stderr: (line) => stderr.push(line)
    })
    expect(fatal).toBe(1)
    expect(stderr[0]).toBe('pr_screenshots failed: Chrome died')
    expect(stderr[1]).toMatch(/exception: noisy/)
    expect(stderr[1]).toMatch(/case dark: boom/)
  })
})
