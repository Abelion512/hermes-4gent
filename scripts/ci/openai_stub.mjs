// A deterministic, offline stand-in for an inference provider.
//
// The PR screenshots workflow starts this on the runner and points the app's
// config.yaml at it, so the chat in a screenshot answers without a network
// call, an API key or a rate limit. It implements the small OpenAI-compatible
// surface the app touches: /v1/models, /v1/models/<id>, /v1/chat/completions
// (streaming and not), and a generic empty list for other GET /v1/ routes.
//
//   STUB_PORT=8971 node scripts/ci/openai_stub.mjs

import http from 'node:http'
import process from 'node:process'
import { realpathSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'

export const DEFAULT_PORT = 8971
export const DEFAULT_HOST = '127.0.0.1'
export const MAX_BODY_BYTES = 1_000_000
export const REPLY =
  'Hello from the local stub. This reply comes from the app running on the runner.'

function sendJson(res, status, body) {
  if (res.writableEnded || res.destroyed) return
  const text = JSON.stringify(body)
  res.writeHead(status, {
    'content-type': 'application/json',
    'content-length': Buffer.byteLength(text)
  })
  res.end(text)
}

function sendError(res, status, message, type = 'invalid_request_error') {
  sendJson(res, status, { error: { message, type } })
}

function requestPath(rawUrl) {
  try {
    return new URL(rawUrl || '/', 'http://127.0.0.1').pathname
  } catch {
    return null
  }
}

function readBody(req, maxBytes, callback) {
  const chunks = []
  let bytes = 0
  let finished = false
  const done = (error) => {
    if (finished) return
    finished = true
    callback(error, error ? '' : Buffer.concat(chunks).toString('utf8'))
  }
  req.on('data', (chunk) => {
    if (finished) return
    bytes += chunk.length
    if (bytes > maxBytes) {
      done(new Error(`request body is larger than ${maxBytes} bytes`))
      return
    }
    chunks.push(chunk)
  })
  req.on('end', () => done(null))
  req.on('error', (error) => done(error))
  req.on('aborted', () => done(new Error('request aborted')))
}

function streamCompletion(res, reply) {
  const id = `chatcmpl-stub-${Date.now()}`
  res.writeHead(200, {
    'content-type': 'text/event-stream',
    'cache-control': 'no-cache',
    connection: 'keep-alive'
  })
  const writeChunk = (delta, finish) => {
    if (res.writableEnded || res.destroyed) return
    res.write(`data: ${JSON.stringify({
      id,
      object: 'chat.completion.chunk',
      created: Math.floor(Date.now() / 1000),
      model: 'mock-model',
      choices: [{ index: 0, delta, finish_reason: finish }]
    })}\n\n`)
  }
  writeChunk({ role: 'assistant', content: '' }, null)
  for (const piece of reply.match(/[\s\S]{1,24}/g) || []) {
    writeChunk({ content: piece }, null)
  }
  writeChunk({}, 'stop')
  if (!res.writableEnded && !res.destroyed) {
    res.write('data: [DONE]\n\n')
    res.end()
  }
}

function handleChat(req, res, { reply, maxBodyBytes }) {
  readBody(req, maxBodyBytes, (error, raw) => {
    if (error) {
      const status = /larger than/.test(error.message) ? 413 : 400
      sendError(res, status, error.message)
      return
    }
    let body
    try {
      body = JSON.parse(raw)
    } catch (parseError) {
      sendError(res, 400, `request body is not valid JSON (${parseError.message})`)
      return
    }
    if (body === null || typeof body !== 'object' || Array.isArray(body)) {
      sendError(res, 400, 'request body must be a JSON object')
      return
    }
    if (body.stream === true) {
      streamCompletion(res, reply)
      return
    }
    sendJson(res, 200, {
      id: `chatcmpl-stub-${Date.now()}`,
      object: 'chat.completion',
      created: Math.floor(Date.now() / 1000),
      model: 'mock-model',
      choices: [{ index: 0, message: { role: 'assistant', content: reply }, finish_reason: 'stop' }],
      usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 }
    })
  })
}

export function createStubServer({ reply = REPLY, maxBodyBytes = MAX_BODY_BYTES } = {}) {
  if (typeof reply !== 'string' || reply.length === 0) {
    throw new Error('reply must be a non-empty string')
  }
  if (!Number.isSafeInteger(maxBodyBytes) || maxBodyBytes <= 0) {
    throw new Error('maxBodyBytes must be a positive whole number')
  }
  const server = http.createServer((req, res) => {
    req.on('error', () => {})
    res.on('error', () => {})
    const method = String(req.method || 'GET').toUpperCase()
    const path = requestPath(req.url)
    if (path === null) {
      sendError(res, 400, 'request URL is not valid')
      return
    }
    if (method === 'GET' && path === '/v1/models') {
      sendJson(res, 200, {
        object: 'list',
        data: [{ id: 'mock-model', object: 'model', owned_by: 'local-stub' }]
      })
      return
    }
    if (method === 'GET' && path.startsWith('/v1/models/')) {
      let id
      try {
        id = decodeURIComponent(path.slice('/v1/models/'.length))
      } catch {
        sendError(res, 400, 'model id is not valid URL encoding')
        return
      }
      if (id === 'mock-model') {
        sendJson(res, 200, { id: 'mock-model', object: 'model', owned_by: 'local-stub' })
      } else {
        sendError(res, 404, `model ${id} does not exist`, 'not_found_error')
      }
      return
    }
    if (method === 'POST' && path === '/v1/chat/completions') {
      handleChat(req, res, { reply, maxBodyBytes })
      return
    }
    if (method === 'GET' && path.startsWith('/v1/')) {
      sendJson(res, 200, { object: 'list', data: [] })
      return
    }
    sendError(res, 404, `no stub route for ${method} ${path}`, 'not_found_error')
  })
  server.on('clientError', (error, socket) => {
    socket.on('error', () => {})
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
  })
  return server
}

export async function startStubServer({
  host = DEFAULT_HOST,
  port = Number(process.env.STUB_PORT || DEFAULT_PORT),
  reply = REPLY,
  maxBodyBytes = MAX_BODY_BYTES,
  log = (text) => console.log(text)
} = {}) {
  if (!Number.isInteger(port) || port < 0 || port > 65535) {
    throw new Error(`STUB_PORT must be an integer from 0 to 65535, got ${process.env.STUB_PORT ?? port}`)
  }
  const server = createStubServer({ reply, maxBodyBytes })
  await new Promise((resolveListen, rejectListen) => {
    const onError = (error) => {
      server.off('listening', onListening)
      rejectListen(error)
    }
    const onListening = () => {
      server.off('error', onError)
      resolveListen()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, host)
  })
  const address = server.address()
  const actualPort = address && typeof address === 'object' ? address.port : port
  log(`stub listening on http://${host}:${actualPort}`)
  return { server, host, port: actualPort, url: `http://${host}:${actualPort}` }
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
  startStubServer().catch((error) => {
    console.error(`openai_stub failed: ${error.message}`)
    process.exitCode = 1
  })
}
