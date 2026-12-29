import { describe, expect, it } from 'vitest'

import { badgeRowAsTextLine, renderableProgram } from './lang-program'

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

  it('is what the renderer hands the library', () => {
    const program = 'root = Col([badges])\nbadges = Row([Badge("a", null, "bot"), Badge("b", null, "sparkles")])'

    expect(renderableProgram(program)).not.toContain('Badge(')
  })
})
