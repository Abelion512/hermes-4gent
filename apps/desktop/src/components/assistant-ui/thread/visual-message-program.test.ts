import { describe, expect, it } from 'vitest'

import {
  assistantProgram,
  hasDrawableText,
  isPlainProse,
  langString,
  programForMessage,
  shouldDrawWithLibrary,
  userProgram
} from './visual-message-program'

describe('visual message programs', () => {
  it('quotes a string so the library reads the same text back', () => {
    expect(langString('hello')).toBe('"hello"')
    expect(langString('a "quoted" word')).toBe('"a \\"quoted\\" word"')
    expect(langString('back\\slash')).toBe('"back\\\\slash"')
    expect(langString('two\nlines')).toBe('"two\\nlines"')
    expect(langString('windows\r\nline')).toBe('"windows\\nline"')
  })

  it('draws an answer as markdown and nothing else', () => {
    expect(assistantProgram('Sudah dikirim.')).toBe('root = Markdown("Sudah dikirim.")')
  })

  it('draws a question on a soft card', () => {
    expect(userProgram('kirim 3 paket')).toBe('root = Card([Markdown("kirim 3 paket")], "soft")')
  })

  it('picks the role, and refuses to draw empty text', () => {
    expect(programForMessage('user', 'x')).toBe(userProgram('x'))
    expect(programForMessage('assistant', 'x')).toBe(assistantProgram('x'))
    expect(hasDrawableText('   \n ')).toBe(false)
    expect(hasDrawableText(' ok ')).toBe(true)
  })
})

describe('plain prose', () => {
  it('keeps anything the default renderer still owns on the default path', () => {
    expect(isPlainProse('Sudah dikirim, Pak.')).toBe(true)
    expect(isPlainProse('Baris satu\nbaris dua')).toBe(true)
    expect(isPlainProse('::ui{title="x"}')).toBe(false)
    expect(isPlainProse('Lihat ![foto](a.png)')).toBe(false)
    expect(isPlainProse('```ts\ncode\n```')).toBe(false)
    expect(isPlainProse('pakai <b>tebal</b>')).toBe(false)
  })
})

describe('streaming', () => {
  it('lets the Hermes renderer draw a growing answer, and the library draw it once it settles', () => {
    expect(shouldDrawWithLibrary({ mode: 'visual', running: true, text: 'Sudah' })).toBe(false)
    expect(shouldDrawWithLibrary({ mode: 'visual', running: false, text: 'Sudah' })).toBe(true)
    expect(shouldDrawWithLibrary({ mode: 'default', running: false, text: 'Sudah' })).toBe(false)
    expect(shouldDrawWithLibrary({ mode: 'visual', running: false, text: '   ' })).toBe(false)
    expect(shouldDrawWithLibrary({ mode: 'visual', running: false, text: '```ts\nx\n```' })).toBe(false)
  })
})
