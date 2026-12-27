/**
 * One library class, named, and nothing else.
 *
 * The Card paints itself from `--_openui-intelligent-card-background` and
 * `--_openui-intelligent-card-border`, declared by the library's own theme layer on the
 * same wrapper we target. Its stylesheet loads after ours, so an equal-specificity
 * declaration of those variables loses: the card kept the package's canvas fill and its
 * 8% hairline while the reference app draws a 4% ink fill with a transparent border.
 *
 * The narrow fix is one rule aimed at the card's own class. This test holds that line:
 * `lang-theme-scope.css` may name exactly one library class, the Card's, and any second
 * one has to arrive as a named exception with its reason rather than by loosening this.
 */
import { readFileSync } from 'node:fs'

import { describe, expect, it } from 'vitest'

/** The named exception. One entry, with the reason above. */
const ALLOWED_LIBRARY_CLASS = '.openui-intelligent-card'

const source = readFileSync(new URL('./lang-theme-scope.css', import.meta.url), 'utf8')

function libraryClassesNamed(css: string): string[] {
  const withoutComments = css.replace(/\/\*[\s\S]*?\*\//g, '')

  return [...new Set(withoutComments.match(/\.openui-intelligent-[a-z-]+/g) ?? [])]
}

describe('library classes in the theme scope stylesheet', () => {
  it('names exactly one, the Card, and only through the named exception', () => {
    expect(libraryClassesNamed(source)).toEqual([ALLOWED_LIBRARY_CLASS])
  })
})
