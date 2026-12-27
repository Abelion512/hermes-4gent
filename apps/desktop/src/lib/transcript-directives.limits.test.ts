import { describe, expect, it } from 'vitest'

import { preprocessMarkdown } from './markdown-preprocess'
import { segmentTranscriptDirectives } from './transcript-directives'

/**
 * The directive reader's guards, pinned at the values it is built on: a
 * paragraph longer than 4,800 characters is not scanned at all, a brace body
 * past 2,048 characters is not a body, a name is at most 64 characters and has
 * to start a word, and a brace that opens and never closes is text.
 *
 * These are the transcript-level limits the old QA suite (openui-qa-*) reached
 * through the renderer. They are asserted against the parser alone here, so a
 * renderer swap cannot take them with it.
 */

const CARD = '::ui{kind="choice" title="Mau kopi apa?" options="Espresso|Latte"}'

/** Only the directives in a paragraph, in written order. */
const directives = (text: string) =>
  (segmentTranscriptDirectives(text) ?? []).flatMap(segment => (segment.kind === 'directive' ? [segment.directive] : []))

/** A message is rendered one paragraph at a time, so the guard is per paragraph. */
const paragraphs = (message: string) => message.split(/\n{2,}/).filter(paragraph => paragraph.trim().length > 0)

describe('transcript directives / the paragraph guard', () => {
  it('[E1] an empty answer holds no directive', () => {
    expect(segmentTranscriptDirectives('')).toBeNull()
  })

  it('[E2] an answer of spaces and newlines holds no directive', () => {
    expect(segmentTranscriptDirectives('   \n\n \t \n')).toBeNull()
  })

  it('[E3] 100,000 characters of prose hold no directive', () => {
    expect(segmentTranscriptDirectives('kata '.repeat(20_000))).toBeNull()
  })

  it('[E4] a card inside a 100,000-character paragraph is not read', () => {
    // The guard is the paragraph's length, not where the card sits in it: one
    // pathological paragraph never gets scanned for cards at all.
    expect(segmentTranscriptDirectives(`${'a'.repeat(100_000)} ${CARD}`)).toBeNull()
  })

  it('[E5] a card after 4,900 characters of prose in the same paragraph is not read', () => {
    expect(segmentTranscriptDirectives(`${'a'.repeat(4_900)} ${CARD}`)).toBeNull()
  })

  it('[E16] a card in a short paragraph after a long one is read', () => {
    // A long answer above does not blind the reader below it: each paragraph is
    // its own scan, so the card in the short one is still found.
    const message = `${'a'.repeat(100_000)}\n\n${CARD}`

    expect(paragraphs(message)).toHaveLength(2)
    expect(directives(paragraphs(message)[1])).toHaveLength(1)
  })
})

describe('transcript directives / the body and name guards', () => {
  it('[P3] a brace body that never closes stays text', () => {
    expect(segmentTranscriptDirectives('::ui{kind="choice" title="x"')).toBeNull()
  })

  it('[P6] a brace body past the 2,048-character cap is not a body', () => {
    expect(segmentTranscriptDirectives(`::ui{title="${'x'.repeat(2_100)}"}`)).toBeNull()
  })

  it('[P19] a JSON object inside a value is not a directive body', () => {
    // A brace body may not hold braces, so a model that pastes JSON into one
    // leaves the whole thing as the text it is instead of drawing half a card.
    expect(segmentTranscriptDirectives('::ui{payload={"a": 1}}')).toBeNull()
  })

  it('[P21] an upper-case directive name is not a directive', () => {
    expect(segmentTranscriptDirectives('::UI{title="x"}')).toBeNull()
  })

  it('[P22] a directive glued to a word is not a directive', () => {
    expect(segmentTranscriptDirectives('lihat::ui{title="x"}')).toBeNull()
  })

  it('[P23] a name past 64 characters is cut at 64, so it can never address a plugin', () => {
    const written = 'a'.repeat(70)
    const parsed = directives(`::${written}{title="x"}`)

    expect(parsed).toHaveLength(1)
    expect(parsed[0].name).toHaveLength(64)
    expect(parsed[0].name).not.toBe(written)
  })
})

describe('transcript directives / how many one paragraph may hold', () => {
  it('[P24] a hundred short directives are all read, in order', () => {
    const text = Array.from({ length: 100 }, (_, index) => `::ui{k="${index}"}`).join(' ')
    const parsed = directives(text)

    expect(parsed).toHaveLength(100)
    expect(parsed[0].attrs.k).toBe('0')
    expect(parsed[99].attrs.k).toBe('99')
  })

  it('[P24b] a paragraph past the length guard reads none of them', () => {
    // There is no separate count cap: the paragraph's own length is the bound,
    // so 200 directives only stop being read once they push it past 4,800.
    const text = Array.from({ length: 200 }, (_, index) => `::ui{k="${'x'.repeat(20)}${index}"}`).join(' ')

    expect(text.length).toBeGreaterThan(4_800)
    expect(segmentTranscriptDirectives(text)).toBeNull()
  })
})

describe('transcript directives / fences, prose and blank lines around a card', () => {
  it('[E8] a directive inside a fenced code block stays code', () => {
    const markdown = ['Example:', '', '```text', CARD, '```'].join('\n')
    const out = preprocessMarkdown(markdown)

    // Nothing is lifted out of the fence: the private-use slot the preprocessor
    // uses for a real directive never appears, and the source survives intact.
    expect(out).toContain(CARD)
    expect(out).not.toContain('\uE000')
  })

  it('[E9] markdown around a card does not stop the card being read', () => {
    const markdown = ['**Ringkasan** biaya:', '', CARD].join('\n')

    expect(preprocessMarkdown(markdown)).toContain(CARD)
    expect(directives(paragraphs(markdown)[1])).toHaveLength(1)
  })

  it('[E10] two hundred blank lines around a card still make one card', () => {
    const message = `${'\n'.repeat(200)}${CARD}${'\n'.repeat(200)}`
    const body = paragraphs(message)

    expect(body).toHaveLength(1)
    expect(directives(body[0])).toHaveLength(1)
  })

  it('[P5] two blocks glued together read as one directive', () => {
    // The second block has no word start, so it is not a second card and it is
    // not silently dropped either: it stays inside the first directive's prose.
    const parsed = directives('::ui{title="A"}::ui{title="B"}')

    expect(parsed).toHaveLength(1)
    expect(parsed[0].attrs.title).toBe('A')
  })
})
