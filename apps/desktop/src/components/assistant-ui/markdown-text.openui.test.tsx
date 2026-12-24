// @vitest-environment jsdom
/**
 * A model that writes its directive on the line after its sentence gets a soft
 * break, which the renderer turns into a `<br>` inside the paragraph. The
 * paragraph used to be disqualified the moment a child was not a string, so the
 * card was never claimed and the reader saw the raw directive: the desktop E2E
 * lane photographed exactly that at c00a7e439a.
 */
import { cleanup, render } from '@testing-library/react'
import { afterEach, describe, expect, it } from 'vitest'

import { registry } from '@/contrib/registry'
import { openUiNativeContributions } from '@/openui/openui-native'

import { MarkdownTextContent } from './markdown-text'
import { paragraphPlainText } from './transcript-directive'

const UI = '::ui{version="1" id="e2e-choice" kind="choice" title="Makan malam ini buat acara apa?" options="Keluarga|Nongkrong bareng temen|Date"}'
const MESSAGE = `Ini kartunya.\n${UI}\n`

describe('paragraphPlainText', () => {
  it('keeps the text of a paragraph whose soft break became a <br>', () => {
    expect(paragraphPlainText(['Ini kartunya.', <br key="br" />, `\n${UI}`])).toBe(`Ini kartunya.\n\n${UI}`)
  })

  it('still disqualifies a paragraph with real inline markup', () => {
    expect(paragraphPlainText(['::ui ', <b key="b">bold</b>])).toBeNull()
  })
})

describe('an assistant message carrying ::ui on the line after its sentence', () => {
  afterEach(cleanup)

  it('claims the directive instead of printing it', () => {
    const dispose = registry.registerMany(openUiNativeContributions)

    try {
      const { container } = render(<MarkdownTextContent isRunning={false} text={MESSAGE} />)

      expect(container.textContent ?? '').not.toContain('::ui{')
      expect(
        container.querySelector('[data-aero-openui]'),
        `the paragraph was claimed and the OpenUI chat surface mounted; html: ${container.innerHTML.slice(0, 400)}`
      ).not.toBeNull()
    } finally {
      dispose()
    }
  })
})
