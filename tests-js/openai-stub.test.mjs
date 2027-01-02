import { afterEach, describe, expect, test } from 'vitest'

import {
  createStubServer,
  DEFAULT_HOST,
  DEFAULT_PORT,
  MAX_BODY_BYTES,
  REPLY,
  startStubServer
} from '../scripts/ci/openai_stub.mjs'

const servers = []

async function start(options = {}) {
  const started = await startStubServer({ port: 0, log: () => {}, ...options })
  servers.push(started.server)
  return started
}

afterEach(async () => {
  for (const server of servers.splice(0)) {
    server.closeAllConnections?.()
    await new Promise((resolve) => server.close(() => resolve()))
  }
})

async function chat(url, body, headers = {}) {
  return fetch(`${url}/v1/chat/completions`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', ...headers },
    body: typeof body === 'string' ? body : JSON.stringify(body)
  })
}

function parseSse(raw) {
  expect(raw.endsWith('\n\n')).toBe(true)
  const events = raw
    .split('\n\n')
    .filter((block) => block.trim() !== '')
  expect(events.at(-1)).toBe('data: [DONE]')
  return events.slice(0, -1).map((block) => {
    expect(block.startsWith('data: ')).toBe(true)
    return JSON.parse(block.slice('data: '.length))
  })
}

describe('stub construction', () => {
  test('rejects impossible options and binds an ephemeral port', async () => {
    expect(() => createStubServer({ reply: '' })).toThrow(/reply/)
    expect(() => createStubServer({ reply: 4 })).toThrow(/reply/)
    expect(() => createStubServer({ maxBodyBytes: 0 })).toThrow(/maxBodyBytes/)
    expect(() => createStubServer({ maxBodyBytes: 1.5 })).toThrow(/maxBodyBytes/)
    for (const port of [-1, 65536, 1.5, Number.NaN]) {
      await expect(startStubServer({ port, log: () => {} })).rejects.toThrow(/STUB_PORT/)
    }
    const started = await start()
    expect(started.port).toBeGreaterThan(0)
    expect(started.host).toBe(DEFAULT_HOST)
    expect(started.url).toBe(`http://${DEFAULT_HOST}:${started.port}`)
    expect(DEFAULT_PORT).toBe(8971)
    expect(MAX_BODY_BYTES).toBeGreaterThan(1000)
  })

  test('the log line names the actual port', async () => {
    const lines = []
    const started = await startStubServer({ port: 0, log: (line) => lines.push(line) })
    servers.push(started.server)
    expect(lines).toEqual([`stub listening on http://${DEFAULT_HOST}:${started.port}`])
  })
})

describe('OpenAI-compatible routes', () => {
  test('answers /v1/models and /v1/models/<id>', async () => {
    const { url } = await start()
    const list = await fetch(`${url}/v1/models?limit=10`)
    expect(list.status).toBe(200)
    expect(list.headers.get('content-type')).toMatch(/application\/json/)
    expect(await list.json()).toEqual({
      object: 'list',
      data: [{ id: 'mock-model', object: 'model', owned_by: 'local-stub' }]
    })

    const model = await fetch(`${url}/v1/models/mock-model`)
    expect(model.status).toBe(200)
    expect(await model.json()).toEqual({ id: 'mock-model', object: 'model', owned_by: 'local-stub' })

    const missing = await fetch(`${url}/v1/models/other-model`)
    expect(missing.status).toBe(404)
    expect(await missing.json()).toMatchObject({
      error: { type: 'not_found_error' }
    })

    const malformed = await fetch(`${url}/v1/models/%E0%A4%A`)
    expect(malformed.status).toBe(400)
    expect(await malformed.json()).toMatchObject({
      error: { type: 'invalid_request_error' }
    })
  })

  test('returns a complete non-streaming chat completion', async () => {
    const { url } = await start()
    const response = await chat(url, {
      model: 'mock-model',
      messages: [{ role: 'user', content: 'hi' }],
      stream: false
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toMatch(/application\/json/)
    const body = await response.json()
    expect(body).toMatchObject({
      object: 'chat.completion',
      model: 'mock-model',
      choices: [{ index: 0, message: { role: 'assistant', content: REPLY }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
    })
    expect(body.id).toMatch(/^chatcmpl-stub-/)
    expect(typeof body.created).toBe('number')
  })

  test('streams SSE chunks whose delta reassembles the reply', async () => {
    const { url } = await start()
    const response = await chat(url, {
      model: 'mock-model',
      messages: [{ role: 'user', content: 'hi' }],
      stream: true
    })
    expect(response.status).toBe(200)
    expect(response.headers.get('content-type')).toBe('text/event-stream')
    expect(response.headers.get('cache-control')).toBe('no-cache')
    const chunks = parseSse(await response.text())
    expect(chunks.length).toBeGreaterThan(2)
    expect(new Set(chunks.map((chunk) => chunk.id)).size).toBe(1)
    expect(chunks[0]).toMatchObject({
      object: 'chat.completion.chunk',
      model: 'mock-model',
      choices: [{ index: 0, delta: { role: 'assistant', content: '' }, finish_reason: null }]
    })
    const text = chunks.map((chunk) => chunk.choices[0].delta.content ?? '').join('')
    expect(text).toBe(REPLY)
    expect(chunks.at(-1).choices[0]).toEqual({ index: 0, delta: {}, finish_reason: 'stop' })
  })

  test('only a boolean true stream field selects streaming', async () => {
    const { url } = await start()
    for (const stream of ['true', 1, null, undefined]) {
      const response = await chat(url, { messages: [], stream })
      expect(response.headers.get('content-type')).toMatch(/application\/json/)
      expect(await response.json()).toMatchObject({ object: 'chat.completion' })
    }
  })

  test('rejects malformed chat bodies with a typed 400', async () => {
    const { url } = await start()
    for (const body of ['', '{', '[]', 'null', '"text"', '42']) {
      const response = await chat(url, body)
      expect(response.status, body).toBe(400)
      expect(await response.json()).toMatchObject({ error: { type: 'invalid_request_error' } })
    }
  })

  test('rejects an oversized body with 413 and still serves the next request', async () => {
    const { url } = await start({ maxBodyBytes: 64 })
    const response = await chat(url, { messages: ['x'.repeat(500)] })
    expect(response.status).toBe(413)
    expect(await response.json()).toMatchObject({ error: { type: 'invalid_request_error' } })
    const next = await chat(url, { messages: [] })
    expect(next.status).toBe(200)
  })

  test('answers other /v1 GETs with an empty list and unknown routes with 404', async () => {
    const { url } = await start()
    const other = await fetch(`${url}/v1/embeddings`)
    expect(other.status).toBe(200)
    expect(await other.json()).toEqual({ object: 'list', data: [] })

    for (const [method, path] of [
      ['DELETE', '/v1/models'],
      ['POST', '/v1/models'],
      ['GET', '/']
    ]) {
      const response = await fetch(`${url}${path}`, { method })
      expect(response.status, `${method} ${path}`).toBe(404)
      expect(await response.json()).toMatchObject({ error: { type: 'not_found_error' } })
    }
  })

  test('custom reply and body limit are honored', async () => {
    const { url } = await start({ reply: 'custom reply text', maxBodyBytes: 10000 })
    const response = await chat(url, { messages: [] })
    expect(await response.json()).toMatchObject({
      choices: [{ message: { content: 'custom reply text' } }]
    })
  })

  test('stresses 60 concurrent model and chat requests without cross-talk', async () => {
    const { url } = await start()
    const requests = Array.from({ length: 60 }, (_, index) => {
      if (index % 3 === 0) {
        return fetch(`${url}/v1/models`).then(async (response) => ({
          kind: 'models',
          ok: response.ok,
          body: await response.json()
        }))
      }
      if (index % 3 === 1) {
        return chat(url, { stream: false, messages: [{ role: 'user', content: `m${index}` }] })
          .then(async (response) => ({ kind: 'json', ok: response.ok, body: await response.json() }))
      }
      return chat(url, { stream: true, messages: [{ role: 'user', content: `m${index}` }] })
        .then(async (response) => ({ kind: 'stream', ok: response.ok, body: await response.text() }))
    })
    const results = await Promise.all(requests)
    for (const [index, result] of results.entries()) {
      expect(result.ok, String(index)).toBe(true)
      if (result.kind === 'models') {
        expect(result.body.data[0].id).toBe('mock-model')
      } else if (result.kind === 'json') {
        expect(result.body.choices[0].message.content).toBe(REPLY)
      } else {
        const chunks = parseSse(result.body)
        expect(chunks.map((chunk) => chunk.choices[0].delta.content ?? '').join('')).toBe(REPLY)
      }
    }
  })
})
