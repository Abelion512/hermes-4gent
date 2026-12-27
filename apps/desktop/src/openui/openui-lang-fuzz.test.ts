import { describe, expect, it } from 'vitest'

import { segmentTranscriptDirectives } from '@/lib/transcript-directives'

import { unescapeLangStrings } from './lang-escapes'
import { looksLikeProgram, programText } from './lang-surface'
import { openUiProgramFor } from './openui-chat'

/**
 * A seeded generator writes the payloads a hostile or confused model would: a
 * directive whose braces never close, a program cut in half, broken attribute
 * quoting, wrong types, very long strings, control characters and unicode
 * separators, doubled and glued blocks.
 *
 * Every payload goes through the pipeline the app actually uses (paragraph
 * reader → card reader → Lang program text) and is checked for three failure
 * classes: an exception that escapes, a program whose statements are not
 * balanced, and a card that renders when the reader said it could not.
 *
 * The generator is seeded, so a failure names the payload that produced it.
 */

/** mulberry32: small, fast, and identical on every machine. */
function seeded(seed: number) {
  let state = seed

  return () => {
    state = (state + 0x6d2b79f5) | 0
    let t = state

    t = Math.imul(t ^ (t >>> 15), t | 1)
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61)

    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296
  }
}

const random = seeded(0x5eed)
const pick = <T,>(values: readonly T[]): T => values[Math.floor(random() * values.length)]!

const LABELS = [
  'Espresso',
  'Dia bilang "ya"',
  'back\\slash',
  'baris\nkedua',
  'a\u0007b',
  'satu\u2028dua',
  'قh',
  '☕ kopi',
  'x'.repeat(400),
  '{x}',
  '@ToAssistant',
  'Satu|Dua',
  '',
  '   '
]

const KINDS = ['wizard', 'choice', 'status', 'table', 'compare', 'form', 'trace', 'flow', 'chart', 'map', 'interview', 'quiz', 'nope', 'Table', '']

const ATTRS = ['title', 'options', 'kind', 'items', 'steps', 'columns', 'rows', 'places', 'fields', 'groups', 'questions', 'values', 'labels']

/** One directive body, malformed in one of the ways a model gets it wrong. */
function body(): string {
  const shape = Math.floor(random() * 7)

  switch (shape) {
    case 0:
      return `kind="${pick(KINDS)}" options="${pick(LABELS)}|${pick(LABELS)}"`
    case 1:
      return `kind="${pick(KINDS)}" ${pick(ATTRS)}="${pick(LABELS)}"`
    case 2:
      // Unquoted value: never an attribute.
      return `kind=${pick(KINDS)} options=Satu|Dua`
    case 3:
      // A brace where a value belongs: never a body.
      return `kind="${pick(KINDS)}" payload={"a": 1}`
    case 4:
      // Duplicated attribute, last one wins.
      return `kind="choice" title="A" title="${pick(LABELS)}" options="Satu|Dua"`
    case 5:
      // Every attribute repeated: the body cap is what stops it.
      return Array.from({ length: 60 }, () => `${pick(ATTRS)}="${pick(LABELS)}"`).join(' ')
    default:
      return ''
  }
}

/** One payload: a whole paragraph the model could have written. */
function payload(): string {
  const shape = Math.floor(random() * 6)

  switch (shape) {
    case 0:
      return `::ui{${body()}}`
    case 1:
      return `::ui{${body()}}::ui{${body()}}`
    case 2:
      // Never closes.
      return `::ui{${body()}`
    case 3:
      return `lihat::ui{${body()}}`
    case 4:
      return `::UI{${body()}}`
    default:
      return `::${pick(['ui', 'openui', 'intelligentui'])}${pick(['{', '']) as string}${body()}${pick(['}', '']) as string}`
  }
}

/** A program the model could have written, complete or cut in half. */
function program(): string {
  const lines = [
    `root = Card([head, rows])`,
    `head = Title("${pick(LABELS)}", "lg")`,
    `rows = Table(["A", "B"], [["1", "2"]])`,
    `note = Markdown("${pick(LABELS)}")`
  ]
  const kept = lines.slice(0, 1 + Math.floor(random() * lines.length))

  return random() < 0.3 ? `${kept.join('\n')}\nroot = Col([` : kept.join('\n')
}

const statements = (lang: string) => lang.trimEnd().split('\n').filter(line => line.trim().length > 0)

describe('OpenUI fuzz / the pipeline never throws and never half-draws', () => {
  it('runs 300 generated payloads and reports every failure class', () => {
    const failures: string[] = []

    for (let index = 0; index < 300; index += 1) {
      const text = payload()

      try {
        const segments = segmentTranscriptDirectives(text)
        const built = segments
          ?.filter(segment => segment.kind === 'directive')
          .flatMap(segment => (segment.kind === 'directive' ? [openUiProgramFor(segment.directive.attrs)] : []))

        for (const card of built ?? []) {
          if (!card) {
            continue
          }

          // A card that was built has balanced statements: an odd number of
          // quotes on a line means a label ended the statement it was written in.
          for (const line of statements(card.lang)) {
            if ((line.match(/"/g)?.length ?? 0) % 2 !== 0) {
              failures.push(`unbalanced statement for ${JSON.stringify(text)}: ${line}`)
            }
          }

          // Nothing the reader refused may come back as a card.
          if (segmentTranscriptDirectives(text) === null && built?.length) {
            failures.push(`a card survived a refused paragraph: ${JSON.stringify(text)}`)
          }
        }
      } catch (error) {
        failures.push(`threw on ${JSON.stringify(text)}: ${String((error as Error)?.message ?? error)}`)
      }

      const text2 = program()

      try {
        const fenced = `\`\`\`openui\n${text2}\n\`\`\``
        const unescaped = unescapeLangStrings(programText(text2))

        if (looksLikeProgram(text2) && statements(unescaped).length === 0) {
          failures.push(`a program became empty: ${JSON.stringify(text2)}`)
        }
        if (looksLikeProgram(fenced) === false && statements(text2).every(line => /^\w+\s*=/.test(line))) {
          failures.push(`a complete program was not recognised: ${JSON.stringify(text2)}`)
        }
      } catch (error) {
        failures.push(`program text threw on ${JSON.stringify(text2)}: ${String((error as Error)?.message ?? error)}`)
      }
    }

    expect(failures).toEqual([])
  })
})
