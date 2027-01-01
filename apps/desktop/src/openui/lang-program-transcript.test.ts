import { describe, expect, it } from 'vitest'

import { badgeRowAsTextLine, looksLikeProgram, programAttempt, programInTranscript, programText, renderableProgram } from './lang-program'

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

/**
 * The five programs below are the shapes Gemini 3.1 Flash Lite answered with on
 * the preview instance (2026-12-27, Visual mode) and the transcript showed as
 * raw OpenUI Lang. Each one is valid: `@openuidev/lang-core`'s `parse` returns
 * the whole program with no error. They all failed this app's own check, because
 * every one of them writes its data as a multi-line array literal, and the check
 * demanded an assignment on every line.
 */
const CAPTURED = {
  /** `$steps = [` … `]`, five objects, then `@Each($steps, …)`. */
  steps: `root = Col([Title("Resep Kopi Susu Gula Aren", "2xl"), Text("Segar dan mudah."), instruction_cards])
$steps = [
  {title: "Siapkan Bahan", desc: "Campurkan 30ml espresso dengan 20ml sirup gula aren."},
  {title: "Larutkan Gula", desc: "Cairkan gula aren batok dengan sedikit air panas."},
  {title: "Racik", desc: "Tuang sirup ke dasar gelas, tambahkan es batu."}
]
instruction_cards = Grid(@Each($steps, "s", Card([Title(s.title, "md"), Text(s.desc, "sm")], 2), 2), 2, 280, 4)`,
  /** A data array of objects, each holding a long URL. */
  laptops: `root = Col([Title("Rekomendasi Laptop Coding 10 Jutaan", "2xl"), Grid(laptopsList, 3, 280, 4), Table(["Model", "RAM"], tableRows)], 4)

laptops = [
    {name: "Lenovo IdeaPad Slim 3", ram: "8GB/16GB", price: "Rp 9.500.000", img: "https://www.lenovo.com/medias/lenovo-laptop-ideapad-slim-3-15-amd-hero.png?context=bWFzdGVyfHJvb3R8MTI3NTkzfGltYWdlL3BuZ3w"},
    {name: "ASUS Vivobook 14 A1405", ram: "16GB", price: "Rp 9.900.000", img: "https://dlcdnwebimgs.asus.com/files/media/1.jpg"}
]`,
  /** The root itself is written across lines. */
  schedule: `root = Col([
  Title("Jadwal Harian Besok", "xl"),
  Text("Berikut adalah rencana kegiatanmu untuk besok " + @FormatDate(@Today(), "long")),
  Row([
    Badge("Fokus", "info"),
    Badge("Kesehatan", "success")
  ], 2, null, null, true),
  Spacer(),
  List(@Each(jadwal, "item", ListItem(item.waktu, item.tugas, item.ikon)), "none", true)
], 4)`,
  /** A table's rows written one row per line. */
  comparison: `root = Col([title, intro, comparison, summary], 6)
title = Title("Perbandingan Kamera: iPhone 16 vs Samsung S25", "xl")
intro = Text("Berikut perbandingan performa kamera antara kedua ponsel.")
comparison = Table(["Fitur", "iPhone 16", "Samsung S25"], [
  ["Sensor Utama", "48 MP", "50 MP"],
  ["Ultra-wide", "12 MP", "12 MP"],
  ["Telephoto (Zoom)", "Digital (Crop)", "3x Optikal"]
])`,
  /** A plain array of strings, then `@Each` over a data array. */
  movies: `root = Col([Title("Rekomendasi Film Weekend", "xl"), Grid([genreCards], 3, 200)], 4)
$genre = "Action"
genres = ["Action", "Comedy", "Drama", "Sci-Fi"]
genreCards = @Each(genres, "g", Pressable([Card([Title(g, "md")], "soft")], @Set($genre, g), $genre == g, 2))
movieData = [
  {title: "Mad Max: Fury Road", genre: "Action", year: 2015},
  {title: "The Hangover", genre: "Comedy", year: 2009}
]`
}

describe('a message that is an OpenUI Lang program', () => {
  for (const [name, program] of Object.entries(CAPTURED)) {
    it(`reads a multi-line program as a program: ${name}`, () => {
      expect(looksLikeProgram(program)).toBe(true)
    })
  }

  it('reads a one-line data array as a program', () => {
    const program = `root = Col([grid], 2)
places = [{name: "Kopi Toko Djawa", area: "Braga"}, {name: "Armor Kopi", area: "Tahura"}]
grid = Grid(@Each(places, "p", Card([Title(p.name, "md"), Badge(p.area, "info")], 2), 2), 2, 280, 4)`

    expect(looksLikeProgram(program)).toBe(true)
  })

  it('counts a bracket inside a string as text, not as nesting', () => {
    expect(looksLikeProgram('root = Col([Text("(satu) [dua] {tiga}")])')).toBe(true)
  })

  it('reads a fenced program the model wrapped, and only that', () => {
    expect(looksLikeProgram('```openui\nroot = Col([Title("a", "md")])\n```')).toBe(true)
    expect(looksLikeProgram('```openui\nroot = Col([Title("a", "md")])\n```\nSemoga membantu!')).toBe(false)
    // An explanation that quotes a program keeps its prose: the message does not
    // open with the program, so it is not an attempt to draw one.
    expect(programAttempt('Penjelasan:\n```openui\nroot = Col([Title("a")])\n```')).toBe(false)
  })

  it('does not read a bracket inside a comment as the start of a statement', () => {
    // A comment line carrying a bracket used to leave the scanner inside a statement
    // it never entered, so the prose after the comment counted as that statement's
    // continuation and the whole message read as a program.
    expect(looksLikeProgram('root = Col([Title("a", "md")])\n// [\nSemoga membantu!')).toBe(false)
  })

  it('keeps prose as prose', () => {
    expect(looksLikeProgram('Berikut rekomendasinya: kopi di Braga, lalu Dago.')).toBe(false)
    expect(looksLikeProgram('Cara memulai: root = Col([...]) adalah awal program.')).toBe(false)
    expect(looksLikeProgram('root = Col([Title("a", "md")])\nSemoga membantu!')).toBe(false)
  })
})

describe('a message that is trying to be a program', () => {
  it('recognises an attempt the transcript cannot draw', () => {
    expect(programAttempt('root = Col([Title("a", "md")])\nSemoga membantu!')).toBe(true)
    expect(programAttempt('root = Card([Title("a", "md")], "soft")')).toBe(true)
  })

  it('leaves ordinary prose alone', () => {
    expect(programAttempt('Berikut rekomendasinya: kopi di Braga.')).toBe(false)
    expect(programAttempt('$name = "Abel"')).toBe(false)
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

describe('a program the model never finished writing', () => {
  /** The model hit its token limit: the opening fence is there, the closing one is not. */
  const TRUNCATED = '```openui\nroot = Col([\n  Title("Jadwal Harian", "xl"),\n  Text("Berikut jadwalmu besok'

  it('reads a fenced program with no closing fence as a program', () => {
    // The reader used to get this as raw source inside a code block: the strict
    // check refused a message that was not only a fence, and the attempt check
    // refused one that did not open with `root =`.
    expect(looksLikeProgram(TRUNCATED)).toBe(true)
    expect(programInTranscript(TRUNCATED)).toBe(true)
  })

  it('reads a fenced program the model labelled with another language', () => {
    const tagged = '```js\nroot = Col([Title("a", "md")])\n```'

    expect(looksLikeProgram(tagged)).toBe(true)
  })

  it('keeps prose that merely ends inside a fence as prose', () => {
    expect(looksLikeProgram(`Penjelasan singkat.\n\n${TRUNCATED}`)).toBe(false)
    expect(programInTranscript(`Penjelasan singkat.\n\n${TRUNCATED}`)).toBe(false)
  })

  it('does not read a truncated program that is not one', () => {
    expect(looksLikeProgram("```python\nprint('halo')")).toBe(false)
  })
})

describe('a message with no text at all', () => {
  it('answers without throwing', () => {
    for (const empty of ['', '   ', '\n\n']) {
      expect(looksLikeProgram(empty)).toBe(false)
      expect(programAttempt(empty)).toBe(false)
      expect(programInTranscript(empty)).toBe(false)
      expect(programText(empty)).toBe('')
    }
  })
})

describe('a fenced program written with CRLF line endings', () => {
  it('reads as a program', () => {
    expect(looksLikeProgram('```openui\r\nroot = Col([Title("a", "md")])\r\n```\r\n')).toBe(true)
  })
})
