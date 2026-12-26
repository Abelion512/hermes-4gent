/**
 * The chat answer layer's own pieces, tested without the library: the program it
 * writes, the kill switch, and the mode. The renderer itself is photographed in
 * the running app by e2e/core/intelligent-ui.spec.ts.
 */
import { afterEach, describe, expect, it, vi } from 'vitest'

import {
  INTELLIGENT_UI_LEGACY_MODE_KEY,
  INTELLIGENT_UI_MODE_KEY,
  intelligentUiLangForChoice,
  intelligentUiMode
} from './intelligent-ui-surface'

const CHOICE = {
  title: 'Makan malam ini buat acara apa?',
  options: ['Keluarga', 'Nongkrong bareng temen', 'Date']
}

const store = (values: Record<string, string>) => {
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => values[key] ?? null
  })
}

afterEach(() => {
  vi.unstubAllGlobals()
})

describe('intelligentUiLangForChoice', () => {
  it('writes the library vocabulary: a Card around a Col of Pressable rows', () => {
    const lang = intelligentUiLangForChoice(CHOICE)

    expect(lang).toContain('root = Card([head, opts]')
    expect(lang).toContain('opts = Col([o0, o1, o2]')
    expect(lang.match(/Pressable\(/g)).toHaveLength(3)
  })

  it('keeps one row per option, in order, with the words intact', () => {
    const lines = intelligentUiLangForChoice(CHOICE).split('\n')
    const rows = lines.filter(line => /^o\d+ = Pressable/.test(line))

    expect(rows).toHaveLength(3)
    expect(rows[0]).toContain('"Keluarga"')
    expect(rows[1]).toContain('"Nongkrong bareng temen"')
    expect(rows[2]).toContain('"Date"')
  })

  it('survives a quote and a newline in an option instead of breaking the program', () => {
    const lang = intelligentUiLangForChoice({ title: 'Kartu', options: ['Dia bilang "ya"', 'baris\nkedua'] })

    expect(lang).toContain('"Dia bilang \\"ya\\""')
    expect(lang).toContain('"baris\\nkedua"')
    expect(lang.split('\n').filter(line => /^o\d+ = Pressable/.test(line))).toHaveLength(2)
  })
})

describe('intelligentUiMode', () => {
  it('opens dark, because the app does', () => {
    store({})

    expect(intelligentUiMode()).toBe('dark')
  })

  it('keeps a light preference written under the legacy key', () => {
    store({ [INTELLIGENT_UI_LEGACY_MODE_KEY]: 'light' })

    expect(intelligentUiMode()).toBe('light')
  })

  it('lets the current key take precedence over the legacy key', () => {
    store({
      [INTELLIGENT_UI_LEGACY_MODE_KEY]: 'light',
      [INTELLIGENT_UI_MODE_KEY]: 'dark'
    })

    expect(intelligentUiMode()).toBe('dark')
  })

  it('follows the stored mode', () => {
    store({ [INTELLIGENT_UI_MODE_KEY]: 'light' })

    expect(intelligentUiMode()).toBe('light')
  })
})
