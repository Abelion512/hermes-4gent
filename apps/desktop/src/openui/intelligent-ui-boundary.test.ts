/**
 * The boundary between the two modes.
 *
 * Default and Visual are peers: Visual has its own render path, and that path
 * may not reach into the Hermes renderer. Three things count as reaching in,
 * and each one fails this test by name so the list stays visible:
 *
 *  1. an import from the Hermes side (`@/app/...`, `@/components/...`);
 *  2. a `className` that comes from a Hermes stylesheet rather than the
 *     library's own `openui-intelligent-*` names;
 *  3. CSS in this directory that styles a library element directly, instead of
 *     going through the theme the library exposes.
 *
 * A red run is the work list, not a broken build: the four surfaces still being
 * ported are expected to show up here until they are drawn by the library.
 */
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const DIR = join(process.cwd(), 'src/openui')
const SOURCES = readdirSync(DIR).filter(name => /\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts') && !name.endsWith('.test.tsx'))
const CSS = readdirSync(DIR).filter(name => name.endsWith('.css'))

/** The Hermes render path. The library's own names never start with these. */
const HERMES_IMPORT = /from\s+['"]@\/(app|components|lib)\//
/** Library elements: styling these from here bypasses the theme. */
const LIBRARY_ELEMENT = /\.(openui-intelligent-[a-z-]+|iui-[a-z-]+)\b/

/**
 * The one exception, named.
 *
 * The Card paints itself from `--_openui-intelligent-card-background` and
 * `--_openui-intelligent-card-border`, declared by the library's theme layer on the
 * wrapper we already target. Its stylesheet loads after ours, so an equal-specificity
 * declaration of those variables loses and the card keeps the package's canvas fill and
 * 8% hairline, while the reference app draws a 4% ink fill with a transparent border.
 * The narrow fix is one rule aimed at the card's own class; `tokens.canvas` and
 * `tokens.border` are untouched for every other component. A second exception has to be
 * added here by name, with its reason, rather than by loosening the check.
 */
const LIBRARY_ELEMENT_EXCEPTIONS = [/\[class\*='openui-intelligent-theme'\] \.openui-intelligent-card \{/]

/**
 * The port is not finished, so the counts below are where it stands, not where it should be.
 * The test is a ratchet: a file may not go above its number, and removing offenders is always
 * allowed. Lower these when the port lands; never raise one to make a red run green.
 */
const IMPORT_BASELINE: Record<string, number> = {
  'lang-emission.ts': 1,
  'openui-emission.ts': 1,
  'openui-native.tsx': 1
}
const CSS_BASELINE: Record<string, number> = { 'intelligent-ui-extensions.css': 12 }

function overBaseline(found: string[], baseline: Record<string, number>): string[] {
  const counts: Record<string, number> = {}
  for (const entry of found) {
    const file = entry.slice(0, entry.indexOf(':'))
    counts[file] = (counts[file] ?? 0) + 1
  }

  return Object.entries(counts)
    .filter(([file, count]) => count > (baseline[file] ?? 0))
    .map(([file, count]) => `${file}: ${count} offenders, baseline ${baseline[file] ?? 0}`)
}

function read(name: string): string {
  return readFileSync(join(DIR, name), 'utf8')
}

describe('Intelligent UI render path boundary', () => {
  it('imports nothing from the Hermes render path', () => {
    const offenders = SOURCES.filter(name => HERMES_IMPORT.test(read(name))).map(name => {
      const line = read(name).split('\n').find(text => HERMES_IMPORT.test(text)) ?? ''

      return `${name}: ${line.trim()}`
    })

    expect(overBaseline(offenders, IMPORT_BASELINE)).toEqual([])
  })

  it('styles no library element from this directory', () => {
    const offenders: string[] = []

    for (const name of CSS) {
      const lines = read(name).split('\n')

      lines.forEach((line, index) => {
        // A selector line only: declarations are fine, the selector is the coupling.
        const excepted = LIBRARY_ELEMENT_EXCEPTIONS.some(exception => exception.test(line))

        if (LIBRARY_ELEMENT.test(line) && line.includes('{') && !excepted) {
          offenders.push(`${name}:${index + 1}: ${line.trim()}`)
        }
      })
    }

    expect(overBaseline(offenders, CSS_BASELINE)).toEqual([])
  })

  it('carries no Hermes stylesheet class on a library element', () => {
    const offenders: string[] = []

    for (const name of SOURCES) {
      const text = read(name)

      for (const match of text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\})/g)) {
        const value = match[1] ?? match[2] ?? ''

        if (/hermes-|\bstyles\./.test(value)) {
          offenders.push(`${name}: ${value.slice(0, 80)}`)
        }
      }
    }

    expect(offenders).toEqual([])
  })
})
