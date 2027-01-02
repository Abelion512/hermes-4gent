import { describe, expect, it } from 'vitest'

import { answersOf, CLARIFY_COMMENT_LABEL, clarifyFallbackLines, clarifyLang } from './clarify-program'

/**
 * The clarify card is built from the tool call's data, not from the model's
 * words, so these tests pin the shapes rather than a snapshot: a choice
 * question stays a choice, a typed question stays typed, the comment is always
 * there and never blocks submit, and nothing to ask produces no card at all.
 */

const single = { question: 'Kapan berangkat?', choices: ['Besok', 'Minggu depan'] }
const multi = { choices: ['Kuliner', 'Belanja', 'Keluarga'], multiSelect: true, question: 'Gaya traveling?' }
const typed = { question: 'Berapa lama tinggal?' }

describe('clarifyLang', () => {
  it('draws a single-choice question as a pick-one list', () => {
    const lang = clarifyLang([single])

    expect(lang).toContain('@Set($q0, [c.label])')
    expect(lang).not.toContain('@Toggle($q0')
    expect(lang).toContain('o0 = [{label: "Besok"}, {label: "Minggu depan"}]')
    expect(lang).toContain('$q0 = []')
  })

  it('draws a multi-choice question as checkboxes', () => {
    const lang = clarifyLang([multi])

    expect(lang).toContain('@Set($q0, @Toggle($q0, c.label))')
    expect(lang).toContain('o0 = [{label: "Kuliner"}, {label: "Belanja"}, {label: "Keluarga"}]')
  })

  it('draws a question without choices as a typed field', () => {
    const lang = clarifyLang([typed])

    expect(lang).toContain('f0 = Input($q0, null, "text", "Jawaban")')
    expect(lang).toContain('$q0 = ""')
    expect(lang).not.toContain('Pressable')
  })

  it('keeps both shapes when one request asks both', () => {
    const lang = clarifyLang([single, typed])

    expect(lang).toContain('q0 = Col([Text("Kapan berangkat?"')
    expect(lang).toContain('q1 = Col([Text("Berapa lama tinggal?"')
    expect(lang).toContain('@Count($q0) == 0 || $q1 == ""')
  })

  it('always offers the optional comment and never lets it block submit', () => {
    const lang = clarifyLang([single])

    expect(lang).toContain(`note = Input($note, "${CLARIFY_COMMENT_LABEL}", "text", "Tidak wajib")`)
    expect(lang).toContain('"Komentar: " + $note')
    // The submit gate names the answers only.
    const gate = lang.split('null, ').pop() ?? ''

    expect(gate).not.toContain('$note')
  })

  it('answers carry every question in order', () => {
    const lang = clarifyLang([single, typed])

    expect(lang).toContain('"Kapan berangkat? : " + @Join($q0, ", ")')
    expect(lang).toContain('"Berapa lama tinggal? : " + $q1')
  })

  it('returns nothing to draw when there is nothing to ask', () => {
    expect(clarifyLang([])).toBe('')
    expect(clarifyLang([{ question: '   ' }])).toBe('')
  })

  it('escapes a question the model wrote with quotes', () => {
    const lang = clarifyLang([{ choices: ['A'], question: 'Mau yang "spesial"?' }])

    expect(lang).toContain('Text("Mau yang \\"spesial\\"?", "sm", "semibold")')
  })
})

describe('answersOf', () => {
  const request = {
    questions: [
      { choices: ['Besok', 'Minggu depan'], multiSelect: false, qid: 'q-1', question: 'Kapan berangkat?' },
      { choices: null, multiSelect: false, qid: 'q-2', question: 'Berapa lama tinggal?' }
    ]
  }

  it('maps each answered line back to its qid', () => {
    const answers = answersOf(request, 'Kapan berangkat? : Minggu depan\nBerapa lama tinggal? : 5 hari\nKomentar: bawa payung')

    expect(answers).toEqual({ 'q-1': 'Minggu depan', 'q-2': '5 hari' })
  })

  it('ignores lines that match no question, including the comment', () => {
    expect(answersOf(request, 'Komentar: bawa payung')).toEqual({})
  })

  it('keeps an empty answer as null rather than a blank string', () => {
    expect(answersOf(request, 'Berapa lama tinggal? : ')).toEqual({ 'q-2': null })
  })
})

describe('clarifyFallbackLines', () => {
  it('keeps the questions readable when the card cannot be drawn', () => {
    const lines = clarifyFallbackLines([single, typed])

    expect(lines[0]).toContain('Kapan berangkat?')
    expect(lines[0]).toContain('Besok / Minggu depan')
    expect(lines[1]).toBe('Berapa lama tinggal?')
  })

  it('is never blank, and always leaves a way to answer', () => {
    for (const questions of [[], [{ question: '   ' }], [single]]) {
      const lines = clarifyFallbackLines(questions)

      expect(lines.length).toBeGreaterThan(0)
      expect(lines.every(line => line.trim() !== '')).toBe(true)
      expect(lines[lines.length - 1]).toContain('kolom chat')
    }
  })

  it('draws no form of its own: every line is text', () => {
    const lines = clarifyFallbackLines([single])

    expect(lines.every(line => typeof line === 'string')).toBe(true)
    expect(lines.join(' ')).not.toContain('Kirim')
  })
})
