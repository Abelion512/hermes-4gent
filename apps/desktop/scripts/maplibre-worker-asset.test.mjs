import assert from 'node:assert/strict'
import { test } from 'vitest'

import { assertMaplibreWorkerAsset, checkMaplibreWorkerAsset, MAPLIBRE_WORKER_FILE } from './maplibre-worker-asset.mjs'

const WORKER_SOURCE = Buffer.from('self.onmessage = () => {}\n')

/** A build whose worker landed where it belongs, with the chunk that asks for it. */
function builtBundle() {
  return {
    'assets/index-abc123.js': { type: 'chunk', fileName: 'assets/index-abc123.js', code: 'console.log(1)' },
    'assets/maplibre-gl-DshNgvd_.js': {
      type: 'chunk',
      fileName: 'assets/maplibre-gl-DshNgvd_.js',
      code: 'new Worker(new URL("./maplibre-gl-worker.mjs", import.meta.url))'
    },
    [MAPLIBRE_WORKER_FILE]: { type: 'asset', fileName: MAPLIBRE_WORKER_FILE, source: WORKER_SOURCE }
  }
}

const readOutput = () => WORKER_SOURCE

test('passes when the worker landed beside the chunks, byte-identical, and a chunk names it', () => {
  assert.deepEqual(checkMaplibreWorkerAsset({ bundle: builtBundle(), workerSource: WORKER_SOURCE, readOutput }), {
    ok: true,
    referrer: 'assets/maplibre-gl-DshNgvd_.js',
    bytes: WORKER_SOURCE.length
  })
})

test('fails when the build emitted no worker asset: the map would draw a blank surface', () => {
  const bundle = builtBundle()
  delete bundle[MAPLIBRE_WORKER_FILE]

  const result = checkMaplibreWorkerAsset({ bundle, workerSource: WORKER_SOURCE, readOutput })

  assert.equal(result.ok, false)
  assert.match(result.error, /did not emit assets\/maplibre-gl-worker\.mjs/)
})

test('fails when the asset is in the bundle but never reached the output directory', () => {
  const result = checkMaplibreWorkerAsset({
    bundle: builtBundle(),
    workerSource: WORKER_SOURCE,
    readOutput: () => {
      throw new Error('ENOENT: no such file or directory')
    }
  })

  assert.equal(result.ok, false)
  assert.match(result.error, /is not on disk/)
})

test('fails when the file on disk is not the package worker: a stale or truncated copy', () => {
  const result = checkMaplibreWorkerAsset({
    bundle: builtBundle(),
    workerSource: WORKER_SOURCE,
    readOutput: () => Buffer.from('self.onmessage = () => {}')
  })

  assert.equal(result.ok, false)
  assert.match(result.error, /not byte-identical/)
})

test('fails when no chunk asks for the worker: a package upgrade that renamed the reference', () => {
  const bundle = builtBundle()
  bundle['assets/maplibre-gl-DshNgvd_.js'] = {
    type: 'chunk',
    fileName: 'assets/maplibre-gl-DshNgvd_.js',
    code: 'new Worker(new URL("./maplibre-gl-worker-v2.mjs", import.meta.url))'
  }

  const result = checkMaplibreWorkerAsset({ bundle, workerSource: WORKER_SOURCE, readOutput })

  assert.equal(result.ok, false)
  assert.match(result.error, /no chunk references maplibre-gl-worker\.mjs/)
})

test('fails when the chunk asking for the worker sits in another directory', () => {
  const bundle = builtBundle()
  bundle['index.js'] = {
    type: 'chunk',
    fileName: 'index.js',
    code: 'new Worker(new URL("./maplibre-gl-worker.mjs", import.meta.url))'
  }
  delete bundle['assets/maplibre-gl-DshNgvd_.js']

  const result = checkMaplibreWorkerAsset({ bundle, workerSource: WORKER_SOURCE, readOutput })

  assert.equal(result.ok, false)
  assert.match(result.error, /another directory/)
})

test('throws with the reason instead of returning it, so the build stops', () => {
  assert.throws(
    () => assertMaplibreWorkerAsset({ bundle: {}, workerSource: WORKER_SOURCE, readOutput }),
    /maplibre worker asset: the build did not emit/
  )
})
