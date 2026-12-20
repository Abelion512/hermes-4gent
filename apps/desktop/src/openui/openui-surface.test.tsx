// @vitest-environment jsdom
import { readFileSync } from 'node:fs'

import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { createPluginContext } from '@/contrib/plugin'
import { registry } from '@/contrib/registry'
import { TRANSCRIPT_DIRECTIVE_AREA, type TranscriptDirectiveContribution } from '@/lib/transcript-directives'

import plugin from '../plugins/aero/plugin'

import { OPENUI_FLAG_KEY, openuiEnabled } from './openui-surface'

/**
 * The switch is the whole contract: on (the default) means the directive is
 * registered and OpenUI draws the card; off means neither. The OpenUI packages
 * are stubbed here so these tests run without them installed and can count
 * whether anything reached for them.
 */
const loaded = vi.hoisted(() => ({ renderer: 0, library: 0 }))

vi.mock('@openuidev/react-lang', async () => {
  loaded.renderer += 1
  const { createElement } = await import('react')

  return {
    Renderer: (props: { response: string }) => createElement('div', { 'data-openui-stub': props.response })
  }
})

vi.mock('@openuidev/react-ui/genui-lib', () => {
  loaded.library += 1

  return { openuiChatLibrary: { root: 'Card' } }
})

const disposers: Array<() => void> = []

afterEach(() => {
  disposers.splice(0).forEach(dispose => dispose())
  cleanup()
})

beforeEach(() => {
  localStorage.clear()
})

const mount = () => plugin.register(createPluginContext('aero', dispose => disposers.push(dispose)))

const directives = (): TranscriptDirectiveContribution[] =>
  registry.getArea(TRANSCRIPT_DIRECTIVE_AREA).map(c => c.data as TranscriptDirectiveContribution)

const directive = (name: string) => directives().find(candidate => candidate.name === name)

describe('openui switch', () => {
  it('is on by default, so the path renders in the product', () => {
    expect(openuiEnabled()).toBe(true)
  })

  it('reads the switch key, and an explicit off wins', () => {
    localStorage.setItem(OPENUI_FLAG_KEY, '0')
    expect(openuiEnabled()).toBe(false)

    localStorage.setItem(OPENUI_FLAG_KEY, '1')
    expect(openuiEnabled()).toBe(true)
  })
})

describe('the openui directive', () => {
  it('is not registered when the switch is off', () => {
    localStorage.setItem(OPENUI_FLAG_KEY, '0')
    mount()

    expect(directive('openui')).toBeUndefined()
    expect(directives().map(candidate => candidate.name)).toContain('ui')
  })

  it('never reaches for the renderer when the switch is off', () => {
    localStorage.setItem(OPENUI_FLAG_KEY, '0')
    const before = loaded.renderer

    mount()

    expect(loaded.renderer).toBe(before)
  })

  it('draws the card through OpenUI with nothing set', async () => {
    mount()

    const renderDirective = directive('openui')?.render

    expect(typeof renderDirective).toBe('function')

    const { container } = render(
      <>
        {renderDirective!({
          attrs: { title: 'Pilih', options: 'Satu|Dua' },
          source: '',
          streaming: false,
          sessionId: 'owner-A'
        })}
      </>
    )

    await waitFor(() => expect(container.querySelector('[data-openui-stub]')).not.toBeNull())

    expect(container.querySelector('[data-openui-stub]')?.getAttribute('data-openui-stub')).toContain(
      'o2 = OptionCard("Dua", "Dua")'
    )
    expect(container.querySelector('[data-aero-openui="surface"]')).not.toBeNull()
  })

  it('shows the words as prose when the data is not a choice', () => {
    localStorage.setItem(OPENUI_FLAG_KEY, '1')
    mount()

    const renderDirective = directive('openui')?.render
    const { container } = render(
      <>{renderDirective!({ attrs: { title: 'Pilih' }, source: '', streaming: false, sessionId: 'owner-A' })}</>
    )

    expect(container.textContent).toBe('Pilih')
    expect(container.querySelector('[data-aero-fallback="openui"]')).not.toBeNull()
  })

  it('draws nothing while the answer is still streaming', () => {
    localStorage.setItem(OPENUI_FLAG_KEY, '1')
    mount()

    const renderDirective = directive('openui')?.render
    const { container } = render(
      <>{renderDirective!({ attrs: { options: 'Satu|Dua' }, source: '', streaming: true, sessionId: 'owner-A' })}</>
    )

    expect(container.innerHTML).toBe('')
  })
})

describe('the switched-off path keeps OpenUI out of the module graph', () => {
  const sources = ['./openui-surface.tsx', './openui-lang.ts', './intelligent-ui-surface.tsx'].map(path => ({
    path,
    source: readFileSync(new URL(path, import.meta.url), 'utf8')
  }))
  // Read at collection time, like the sources above, and through a variable: a
  // literal inside `new URL(..., import.meta.url)` is rewritten by the bundler
  // into a dev-server URL, which readFileSync rejects as "not a file: scheme".
  const targetStylesheet = './openui-touch-targets.css'
  const cssSource = readFileSync(new URL(targetStylesheet, import.meta.url), 'utf8')

  for (const { path, source } of sources) {
    it(`${path} imports no OpenUI package at module scope`, () => {
      expect(source).not.toMatch(/^\s*import\s[^;]*from\s+['"]@openuidev\//m)
      expect(source).not.toMatch(/^\s*import\s+['"]@openuidev\//m)
    })
  }

  it('reaches the renderer and both stylesheets through dynamic imports only', () => {
    const source = sources[0].source

    expect(source).toContain("import('@openuidev/react-lang')")
    expect(source).toContain("import('@openuidev/react-ui/genui-lib')")
    expect(source).toContain("import('@openuidev/react-ui/layered/styles/index.css')")
    expect(source).toContain("import('./openui-monochrome.css')")
  })

  it('sets the 44px target on both surfaces, and only the target and the shape', () => {
    const source = sources[0].source
    const css = cssSource

    // Unconditional: the target is an accessibility floor, not part of a look.
    expect(source).toContain("import('./openui-touch-targets.css')")
    expect(source).not.toContain("openuiStyle() === 'library' ? Promise.resolve({}) : import('./openui-touch-targets.css')")

    // Both wrappers: the directive surface and the chat cards.
    expect(css).toContain('.hermes-openui-surface button')
    expect(css).toContain('.hermes-openui-chat button.openui-button')
    expect(css).toContain('min-height: 44px')

    // And both loaders: the directive surface, and the two gallery/chat entry points
    // that draw the chat cards. Removing either one would take the chat cards back to
    // 32px with no test failing.
    const chatLoader = sources.find(entry => entry.path === './intelligent-ui-surface.tsx')!.source
    expect(chatLoader.match(/import\('\.\/openui-touch-targets\.css'\)/g) ?? []).toHaveLength(2)

    // The shape the aero contract states: an action has no radius, an icon control 4px.
    expect(css).toContain('border-radius: 0;')
    expect(css).toContain('border-radius: 4px;')

    // Nothing else rides along: the declarations, with the commentary stripped.
    const declarations = css.replace(/\/\*[\s\S]*?\*\//g, '')
    expect(declarations).not.toMatch(/\bcolor:|background|font-|padding|margin|border-width|opacity/)
  })
})
