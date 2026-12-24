/**
 * The chat's OpenUI directive has to survive the prose pipeline and still build
 * a program: markdown preprocessing must hand `::ui{...}` to the parser with its
 * braces intact, the parser must read its attributes, and the program builder
 * must accept them. When any link breaks, the reader gets the raw directive as
 * prose — which is what the desktop E2E lane photographed at c00a7e439a.
 */
import { describe, expect, it } from 'vitest'

import { preprocessMarkdown } from '@/lib/markdown-preprocess'
import { segmentTranscriptDirectives } from '@/lib/transcript-directives'

import { openUiProgramFor } from './openui-chat'

const CHOICE =
  '::ui{version="1" id="e2e-choice" kind="choice" title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date" step="2" of="4"}'
const MESSAGE = `Ini kartunya.\n${CHOICE}\n`

const directiveOf = (text: string) =>
  segmentTranscriptDirectives(text)?.find(segment => segment.kind === 'directive')

describe('the ::ui directive through the prose pipeline', () => {
  it('keeps the directive byte-for-byte through markdown preprocessing', () => {
    expect(preprocessMarkdown(MESSAGE)).toContain(CHOICE)
  })

  it('segments it into a directive whose attributes the parser read', () => {
    const found = directiveOf(preprocessMarkdown(MESSAGE))

    expect(found, 'the parser claimed ::ui').toBeDefined()

    if (found?.kind !== 'directive') {
      throw new Error('not a directive')
    }

    expect(found.directive.name).toBe('ui')
    expect(found.directive.attrs.kind).toBe('choice')
    expect(found.directive.attrs.id).toBe('e2e-choice')
    expect(found.directive.attrs.options).toBe('Keluarga|Nongkrong bareng temen|Date')
  })

  it('builds a program from those attributes', () => {
    const found = directiveOf(preprocessMarkdown(MESSAGE))

    if (found?.kind !== 'directive') {
      throw new Error('not a directive')
    }

    expect(openUiProgramFor(found.directive.attrs)).not.toBeNull()
  })
})
