/**
 * Types for `aero-baseline.mjs`, the bundled Aero core.
 *
 * The module is plain JavaScript and `apps/desktop/tsconfig.json` keeps
 * `allowJs: false`, so a `.mjs` import has no declaration of its own. This file
 * declares exactly the surface `plugin.ts` uses, with the shapes the module
 * actually exports, rather than widening the module to `any`.
 */
import type { PluginContext } from '@hermes/plugin-sdk'

/** One card kind's input attribute and its row bounds. */
export interface CatalogEntry {
  readonly input: string
  readonly max: number
  readonly min?: number
  readonly event?: 'answer' | 'local'
}

/** Every kind the baseline knows, with the attribute it reads and its bounds. */
export declare const catalog: Readonly<Record<string, CatalogEntry>>

/**
 * The card the baseline draws for these attributes, or a refusal carrying the
 * sentence to show instead. The card shapes differ per kind, so the result is
 * left open here; callers read the fields the kind they asked for defines.
 */
export declare function normalize(attrs: Readonly<Record<string, string>>): Record<string, unknown> | null

declare const aero: {
  readonly id: string
  readonly name: string
  register(ctx: PluginContext): void
}

export default aero
