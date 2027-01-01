export declare const MAPLIBRE_WORKER_FILE: string

export type MaplibreWorkerAssetCheck =
  | { ok: true; referrer: string; bytes: number }
  | { ok: false; error: string }

export interface MaplibreWorkerAssetOptions {
  bundle: Record<string, { type?: string; fileName?: string; code?: string }> | null | undefined
  workerSource: Uint8Array | Buffer | string
  readOutput: (fileName: string) => Uint8Array | Buffer | string
}

export declare function checkMaplibreWorkerAsset(options: MaplibreWorkerAssetOptions): MaplibreWorkerAssetCheck

export declare function assertMaplibreWorkerAsset(options: MaplibreWorkerAssetOptions): {
  referrer: string
  bytes: number
}
