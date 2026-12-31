// Build-time guard for the MapLibre worker asset.
//
// MapLibre builds its worker URL at runtime from its own `import.meta.url`, so the bundler never
// sees `maplibre-gl-worker.mjs` as a module dependency and never emits it: the worker 404s, the
// style never loads, and the map draws only its background. `vite.config.ts` emits the file
// beside the renderer chunks, where that relative URL resolves; this check is what makes the
// fix hold. It reads the build's own output, so a package upgrade that renames the worker, a
// chunk-layout change, or the plugin dropping out of the config fails the build instead of
// shipping a blank map that nobody notices until someone opens the surface.
//
// Pure, so it is unit tested (maplibre-worker-asset.test.mjs) without running a build.

import path from 'node:path'

/** Where the worker lands, relative to the build's output root: beside the renderer chunks. */
export const MAPLIBRE_WORKER_FILE = 'assets/maplibre-gl-worker.mjs'

/** The file name MapLibre's own code builds its worker URL from. */
const WORKER_REFERENCE = 'maplibre-gl-worker.mjs'

/**
 * @param {{
 *   bundle: Record<string, { type?: string, fileName?: string, code?: string }> | null | undefined,
 *   workerSource: Uint8Array | Buffer | string,
 *   readOutput: (fileName: string) => Uint8Array | Buffer | string
 * }} options
 * @returns {{ ok: true, referrer: string, bytes: number } | { ok: false, error: string }}
 */
export function checkMaplibreWorkerAsset({ bundle, workerSource, readOutput }) {
  if (!bundle || !bundle[MAPLIBRE_WORKER_FILE]) {
    return { ok: false, error: `the build did not emit ${MAPLIBRE_WORKER_FILE}` }
  }

  let written
  try {
    written = readOutput(MAPLIBRE_WORKER_FILE)
  } catch (error) {
    const reason = error instanceof Error ? error.message : String(error)
    return { ok: false, error: `${MAPLIBRE_WORKER_FILE} is not on disk after the build: ${reason}` }
  }

  const expected = Buffer.from(workerSource)
  if (!Buffer.from(written).equals(expected)) {
    return { ok: false, error: `${MAPLIBRE_WORKER_FILE} on disk is not byte-identical to the package's worker` }
  }

  const referrer = Object.values(bundle).find(
    file => file && file.type === 'chunk' && typeof file.code === 'string' && file.code.includes(WORKER_REFERENCE)
  )
  if (!referrer) {
    return {
      ok: false,
      error:
        `no chunk references ${WORKER_REFERENCE}: the emitted file is dead weight, and the map's worker URL ` +
        'resolves to nothing'
    }
  }
  if (path.posix.dirname(referrer.fileName ?? '') !== path.posix.dirname(MAPLIBRE_WORKER_FILE)) {
    return {
      ok: false,
      error: `${referrer.fileName} asks for the worker from another directory, so its relative URL cannot resolve`
    }
  }

  return { ok: true, referrer: referrer.fileName, bytes: expected.length }
}

/**
 * The same check, thrown: the build stops here rather than shipping the file unchecked.
 *
 * @param {Parameters<typeof checkMaplibreWorkerAsset>[0]} options
 * @returns {{ referrer: string, bytes: number }}
 */
export function assertMaplibreWorkerAsset(options) {
  const result = checkMaplibreWorkerAsset(options)

  if (!result.ok) {
    throw new Error(`maplibre worker asset: ${result.error}`)
  }

  return { referrer: result.referrer, bytes: result.bytes }
}
