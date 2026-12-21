import { afterEach, describe, expect, it } from 'vitest'

import { createPluginContext } from '@/contrib/plugin'
import { registry } from '@/contrib/registry'
import { TRANSCRIPT_DIRECTIVE_AREA, type TranscriptDirectiveContribution } from '@/lib/transcript-directives'

import plugin from './plugin'

const disposers: Array<() => void> = []

afterEach(() => {
  disposers.splice(0).forEach(dispose => dispose())
})

const directives = (): TranscriptDirectiveContribution[] =>
  registry.getArea(TRANSCRIPT_DIRECTIVE_AREA).map(c => c.data as TranscriptDirectiveContribution)

const mount = () => plugin.register(createPluginContext('aero', dispose => disposers.push(dispose)))

describe('aero plugin', () => {
  it('keeps the Aero identity the transcript cards are keyed on', () => {
    expect(plugin.id).toBe('aero')
    expect(plugin.name).toBe('Aero')
  })

  it('registers the ::ui baseline directive', () => {
    mount()
    expect(directives().map(d => d.name)).toContain('ui')
  })

  it('registers the two visual-card directives with renderers', () => {
    mount()

    const names = directives().map(d => d.name)

    expect(names).toContain('visualcard')
    expect(names).toContain('visualcards')
    expect(
      directives()
        .filter(d => d.name.startsWith('visualcard'))
        .every(d => typeof d.render === 'function')
    ).toBe(true)
  })

  it('hands a ::ui card to the OpenUI surface while the switch is on', () => {
    mount()

    const ui = directives().find(d => d.name === 'ui')!
    const element = ui.render({
      attrs: { id: 'x', kind: 'wizard', steps: 'Satu|Dua', title: 'Rencana', version: '1' },
      sessionId: 'owner-A',
      source: '::ui{kind="wizard"}',
      streaming: false
    }) as unknown as {
      props: { children?: { props: { kind?: string; lang?: string } }; off?: unknown }
      type: unknown
    }

    // The directive returns the switch's gate; inside it is the OpenUI surface
    // carrying the program for the card, and `off` is the baseline card the switch
    // puts back — not the baseline card the switch-off tests assert on.
    expect(typeof element.type).toBe('function')
    expect(element.props.children?.props.kind).toBe('wizard')
    expect(element.props.children?.props.lang).toContain('root = Card(')
    expect(element.props.off).toBeTruthy()
  })

  it('unregisters every directive when the plugin is disposed', () => {
    mount()
    disposers.splice(0).forEach(dispose => dispose())
    expect(directives()).toHaveLength(0)
  })
})
