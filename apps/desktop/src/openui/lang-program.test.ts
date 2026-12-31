import { describe, expect, it } from 'vitest'

import { badgeRowAsTextLine, looksLikeProgram, programInTranscript, renderableProgram } from './lang-program'

describe('a row of badges draws as one line of dim text', () => {
  it('turns a badge row into a single muted line, with no icon asked for', () => {
    const program = [
      'root = Col([head, badges])',
      'head = Title("AI Agent", "xl")',
      'badges = Row([Badge("1 komponen", null, "bot"), Badge("1 paradigma", "purple", "sparkles"), Badge("banyak agen", "info", "users")], 1, null, null, true)'
    ].join('\n')

    const drawn = badgeRowAsTextLine(program)

    expect(drawn).toContain('badges = Text("1 komponen \u00b7 1 paradigma \u00b7 banyak agen", "sm", "muted")')
    expect(drawn).not.toContain('Badge(')
    expect(drawn).not.toContain('sparkles')
    expect(drawn).toContain('root = Col([head, badges])')
  })

  it('leaves a row that is not a set of badges alone', () => {
    const program = 'row = Row([Caption("Analogi"), Spacer(), Text("Satu karyawan", "sm")])'

    expect(badgeRowAsTextLine(program)).toBe(program)
  })

  it('leaves a row with a dynamic label alone instead of dropping that label', () => {
    // A literal-only regex used to collect just the quoted labels and rewrite the row, which
    // silently deleted the badge the model asked for. The row now stays as it is.
    const state =
      'badges = Row([Badge("1 komponen", null, "bot"), Badge("1 paradigma", "purple"), Badge($label, "info", "users")])'
    const concat =
      'badges = Row([Badge("1 komponen", null, "bot"), Badge("1 paradigma", "purple"), Badge($n + " agen", "info", "users")])'

    expect(badgeRowAsTextLine(state)).toBe(state)
    expect(badgeRowAsTextLine(concat)).toBe(concat)
  })

  it('leaves a row alone when a label starts with a literal and goes on', () => {
    // The scan used to stop right after a complete string literal, so `"Sep " + $n` read as the
    // whole label: the row folded and the `$n` half of it was silently dropped. A literal only
    // counts when the argument really ends after it.
    const program = 'badges = Row([Badge("Sep " + $n, null, "bot"), Badge("ok", null, "sparkles")])'

    expect(badgeRowAsTextLine(program)).toBe(program)
  })

  it('folds a label that contains a comma', () => {
    // The argument scan used to stop at the first comma, so `"a, b"` read as `"a` and the row
    // stayed unfolded — a regression for every label with a comma in it.
    const program = 'badges = Row([Badge("a, b", null, "bot"), Badge("c", "info")])'

    expect(badgeRowAsTextLine(program)).toBe('badges = Text("a, b \u00b7 c", "sm", "muted")')
  })

  it('keeps an escaped quote in the program the renderer hands the library', () => {
    // The pipeline unescaped `\\"` into a bare quote, so the library read `"say "` as the label
    // and everything after the quote was lost.
    const program = 'badges = Row([Badge("say \\"hi\\"", null, "bot"), Badge("ok", "info")])'

    // Folded, but the escape survives: the library still reads one label, `say "hi" · ok`.
    expect(renderableProgram(program)).toBe('badges = Text("say \\"hi\\" \u00b7 ok", "sm", "muted")')
  })

  it('is what the renderer hands the library', () => {
    const program = 'root = Col([badges])\nbadges = Row([Badge("a", null, "bot"), Badge("b", null, "sparkles")])'

    expect(renderableProgram(program)).not.toContain('Badge(')
  })
})

const PROGRAM = ['root = Col([', '  Text("Ringkasan")', '])'].join('\n')

/** The model's slip: one line of prose under an otherwise valid program. */
const ATTEMPT = `${PROGRAM}\n\nSemoga membantu.`

const PROSE = 'Berikut ringkasannya, sudah saya buatkan.'

describe('programInTranscript', () => {
  it('treats a program the library can draw as a program', () => {
    expect(looksLikeProgram(PROGRAM)).toBe(true)
    expect(programInTranscript(PROGRAM)).toBe(true)
  })

  it('treats an attempt as a program even though the strict check refuses it', () => {
    // The strict check said "not a program", so the transcript handed the whole
    // program to the markdown renderer and the reader got `root = Col([...])`
    // as paragraphs instead of the card.
    expect(looksLikeProgram(ATTEMPT)).toBe(false)
    expect(programInTranscript(ATTEMPT)).toBe(true)
  })

  it('leaves prose alone, including prose that quotes a program further down', () => {
    expect(programInTranscript(PROSE)).toBe(false)
    expect(programInTranscript(`Begini bentuknya:\n\n${PROGRAM}`)).toBe(false)
  })
})
