/**
 * The boundary between the two modes.
 *
 * Default and Visual are peers: Visual has its own render path, and that path
 * may not reach into the Hermes renderer. Three things count as reaching in,
 * and each one fails this test by name so the list stays visible:
 *
 *  1. an import from the Hermes side (`@/app/...`, `@/components/...`, `@/lib/...`);
 *  2. a `className` that comes from a Hermes stylesheet rather than the library's own names;
 *  3. CSS in this directory that styles a library element directly, instead of
 *     going through the theme the library exposes.
 *
 * What counts as a library element is the library's own `openui-intelligent-*`
 * prefix, and nothing else. This directory also owns an `iui-*` namespace of its own
 * (`iui-map-slot`, `iui-map-pin`, `iui-image`, `iui-product-*`) for the DOM the map
 * and the extension components build themselves; styling those is styling our own
 * elements, not reaching past the theme. The first version of this guard counted
 * every `iui-*` selector and flagged 60 of our own rules as offenders, which buried
 * the one real hit under them.
 *
 * The counts below are where the port stands, not where it should be: a file may not
 * go above its number, and removing offenders is always allowed. Lower these when the
 * port lands; never raise one to make a red run green.
 */
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'

import { describe, expect, it } from 'vitest'

const DIR = join(process.cwd(), 'src/openui')
const SOURCES = readdirSync(DIR).filter(name => /\.(ts|tsx)$/.test(name) && !name.endsWith('.test.ts') && !name.endsWith('.test.tsx'))
const CSS = readdirSync(DIR).filter(name => name.endsWith('.css'))

/** The Hermes render path. The library's own names never start with these. */
const HERMES_IMPORT = /from\s+['"]@\/(app|components|lib)\//
/** Library elements: styling these from here bypasses the theme. */
const LIBRARY_ELEMENT = /\.(openui-intelligent-[a-z-]+)\b/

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
const LIBRARY_ELEMENT_EXCEPTIONS = [
  /^\[class\*='openui-intelligent-theme'\] \.openui-intelligent-card \{$/,
  // A set of exactly three cards is pinned to three columns: the library aims its inline template at
  // three and the transcript column resolves that to two, leaving an empty slot in the first row.
  /^\[class\*='openui-intelligent-theme'\] \.openui-intelligent-grid:has\(> :nth-child\(3\):last-child\) \{$/,
  // Every card in a row is as tall as the tallest one, and the height lives on the card.
  /^\[class\*='openui-intelligent-theme'\] \.openui-intelligent-grid > \.openui-intelligent-card \{$/,
  // A set where only some cards carry a photo reserves the photo box in the ones that do not, so the
  // row keeps one rhythm; the box is drawn by the card itself.
  /^> \.openui-intelligent-card:not\(:has\(\.iui-image\)\)::before \{$/,
  // Phone body copy reads at regular weight on a 26px line; the library draws it at 500, which is the
  // weight this rule has to reach, and the text block is where the size lives.
  /^\[class\*='openui-intelligent-theme'\] \.openui-intelligent-text \{$/
] \.openui-intelligent-text \{/
]

/**
 * Where the port stands today, file by file. Each entry is a surface still drawn
 * through the Hermes side and waiting for its library replacement.
 */
const IMPORT_BASELINE: Record<string, number> = {
  'intelligent-ui-extensions.tsx': 1,
  'lang-emission.ts': 1,
  'lang-surface.tsx': 2,
  'openui-emission.ts': 1,
  'openui-native.tsx': 1
}
const CSS_BASELINE: Record<string, number> = { 'intelligent-ui-extensions.css': 1 }

/** One CSS line that styles a library element, as `line: text`. */
function cssOffenders(text: string): string[] {
  return text.split('\n').flatMap((line, index) => {
    const excepted = LIBRARY_ELEMENT_EXCEPTIONS.some(exception => exception.test(line))

    return LIBRARY_ELEMENT.test(line) && line.includes('{') && !excepted ? [`${index + 1}: ${line.trim()}`] : []
  })
}

/**
 * Every import of the Hermes render path in a file.
 *
 * All of them, not the first: a file that already imports one thing from `@/components`
 * may not import a second for free, and counting only the first line hid that.
 */
function importOffenders(name: string, text: string): string[] {
  return text
    .split('\n')
    .filter(entry => HERMES_IMPORT.test(entry))
    .map(entry => `${name}: ${entry.trim()}`)
}

/**
 * Every `className` that comes from a Hermes stylesheet.
 *
 * The three shapes a class name is written in: a plain string, a template literal, and
 * an expression. The expression branch is the one that used to be missed, so
 * `className={styles.card}` and `className={cx('hermes-panel')}` passed unseen.
 */
function classOffenders(name: string, text: string): string[] {
  return Array.from(text.matchAll(/className=(?:"([^"]*)"|\{`([^`]*)`\}|\{([^}]*)\})/g))
    .map(match => match[1] ?? match[2] ?? match[3] ?? '')
    .filter(value => /hermes-|\bstyles\./.test(value))
    .map(value => `${name}: ${value.slice(0, 80)}`)
}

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
    const offenders = SOURCES.flatMap(name => importOffenders(name, read(name)))

    expect(overBaseline(offenders, IMPORT_BASELINE)).toEqual([])
  })

  it('styles no library element from this directory', () => {
    const offenders = CSS.flatMap(name => cssOffenders(read(name)).map(entry => `${name}:${entry}`))

    expect(overBaseline(offenders, CSS_BASELINE)).toEqual([])
  })

  it('carries no Hermes stylesheet class on a library element', () => {
    const offenders = SOURCES.flatMap(name => classOffenders(name, read(name)))

    expect(offenders).toEqual([])
  })
})

/**
 * The guard has to be able to fail.
 *
 * A check that never reports anything is decoration: the three rules above are only
 * worth having if a violation actually shows up in them. Each case here hands the same
 * function a file that breaks the rule on purpose and expects the hit, and the last one
 * hands it our own `iui-*` selector, which must NOT be reported.
 */
describe('the boundary guard itself', () => {
  it('reports an import of the Hermes render path', () => {
    expect(importOffenders('example.tsx', "import { Button } from '@/components/ui/button'")).toHaveLength(1)
    expect(importOffenders('example.tsx', "import { helper } from './local-helper'")).toHaveLength(0)
    // Every line, not just the first: a second import into the same file is a second reach.
    expect(
      importOffenders('example.tsx', "import { Button } from '@/components/ui/button'\nimport { Icon } from '@/components/ui/icon'")
    ).toHaveLength(2)
  })

  it('reports CSS that styles a library element', () => {
    expect(cssOffenders('.openui-intelligent-card {\n  color: red;\n}')).toHaveLength(1)
    // The named exception is the card's own rule under the theme wrapper, and only that rule.
    expect(cssOffenders("[class*='openui-intelligent-theme'] .openui-intelligent-card {")).toHaveLength(0)
    // Our own namespace is not the library's: styling it is not reaching past the theme.
    expect(cssOffenders('.iui-map-pin {\n  color: red;\n}')).toHaveLength(0)
    expect(cssOffenders('.iui-product-title {')).toHaveLength(0)
  })

  it('reports a Hermes class name on an element', () => {
    expect(classOffenders('example.tsx', 'className="hermes-card"')).toHaveLength(1)
    expect(classOffenders('example.tsx', 'className={`${styles.card}`}')).toHaveLength(1)
    expect(classOffenders('example.tsx', 'className={styles.card}')).toHaveLength(1)
    expect(classOffenders('example.tsx', "className={cx('hermes-panel')}")).toHaveLength(1)
    expect(classOffenders('example.tsx', 'className="openui-intelligent-card"')).toHaveLength(0)
  })
})
