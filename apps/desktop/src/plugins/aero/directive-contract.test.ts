import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

import contract from './directive-contract.json'

/**
 * Parity guard for the port: the twelve `::ui` kinds documented in
 * directive-contract.json must all still be implemented in the bundled
 * baseline. Stellarium's own drift test tokenizes the bundle to catch a
 * documented kind whose branch was deleted; this is the same check at the
 * level the port needs, against the byte-identical bundle.
 */
const baselineSource = readFileSync(new URL('./aero-baseline.mjs', import.meta.url), 'utf8')
const kinds = Object.keys(contract.kinds)

describe('aero directive contract', () => {
  it('pins twelve kinds', () => {
    expect(kinds).toHaveLength(12)
  })

  it('implements every documented kind in the bundled baseline', () => {
    // A kind is implemented when the bundle compares against its name, the way
    // the renderer dispatches: `kind === 'table'` (the bundle mixes quote
    // styles, so both are accepted).
    const dispatched = (kind: string) =>
      new RegExp(`(===?|!==?)\\s*["']${kind}["']`).test(baselineSource)

    expect(kinds.filter(kind => !dispatched(kind))).toEqual([])
  })

  it('documents attrs and a description for every kind', () => {
    for (const [kind, meta] of Object.entries(contract.kinds)) {
      expect(Array.isArray(meta.attrs), kind).toBe(true)
      expect(meta.description.trim(), kind).not.toBe('')
    }
  })
})
