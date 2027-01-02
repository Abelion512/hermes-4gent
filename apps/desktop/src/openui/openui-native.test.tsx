// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarkdownTextContent } from '@/components/assistant-ui/markdown-text'
import { TranscriptDirectiveLeaf } from '@/components/assistant-ui/transcript-directive'
import { registry } from '@/contrib/registry'
import { TRANSCRIPT_DIRECTIVE_AREA, type TranscriptDirectiveContribution } from '@/lib/transcript-directives'

import { openUiNativeContributions } from './openui-native'
import { openuiEnabled } from './openui-surface'

/** OpenUI is native but opt-in: `?openui=1` turns it on for the page, nothing else does. */
vi.mock('@openuidev/react-lang', async () => {
  const { createElement } = await import('react')

  return {
    Renderer: (props: { response: string }) => createElement('div', { 'data-openui-stub': props.response }),
    // The Intelligent UI surface's extensions register through these; the stub
    // surface only needs them to exist.
    defineAction: () => ({}),
    defineComponent: () => ({}),
    tagSchemaId: () => ({}),
    reactive: (value: unknown) => value
  }
})

vi.mock('@openuidev/intelligent-ui-library', async () => {
  const { createElement } = await import('react')

  return {
    ThemeProvider: (props: { children?: unknown }) => createElement('div', null, props.children as never),
    library: { extend: () => ({}) }
  }
})

const disposers: Array<() => void> = []

const claims = (): Array<{ id: string; name: string }> =>
  registry.getArea(TRANSCRIPT_DIRECTIVE_AREA).map(c => ({
    id: c.id,
    name: (c.data as TranscriptDirectiveContribution).name
  }))

/**
 * The core's own registration, the way `app/contrib/controller.tsx` does it at
 * boot: the OpenUI directives are claimed only on a page opened with `?openui=1`.
 */
const mountCore = () =>
  disposers.push(registry.registerMany(openuiEnabled() ? openUiNativeContributions : []))

afterEach(() => {
  disposers.splice(0).forEach(dispose => dispose())
  cleanup()
})

describe('Hermes UI, the default', () => {
  it('claims no OpenUI directive at all', () => {
    mountCore()

    expect(claims().map(c => c.name)).not.toContain('openui')
    expect(claims().map(c => c.name)).not.toContain('intelligentui')
    expect(claims().map(c => c.name)).not.toContain('ui')
  })

  it('leaves the directive as the prose it is', () => {
    mountCore()

    const { container } = render(
      <MarkdownTextContent isRunning={false} text={'::openui{title="Pilih" options="Satu|Dua"}'} />
    )

    expect(container.querySelector('[data-openui-stub]')).toBeNull()
    expect(container.textContent).toContain('::openui')
  })

  it('still reads the legacy ?openui=0 as off', () => {
    window.history.replaceState({}, '', '/?openui=0')
    mountCore()

    expect(claims().map(c => c.name)).not.toContain('openui')

    window.history.replaceState({}, '', '/')
  })
})

describe('OpenUI, opted in with ?openui=1', () => {
  beforeEach(() => {
    window.history.replaceState({}, '', '/?openui=1')
  })

  afterEach(() => {
    window.history.replaceState({}, '', '/')
  })

  it('claims ::openui, ::intelligentui and ::ui from the core alone', () => {
    mountCore()

    expect(claims().map(c => c.name)).toEqual(expect.arrayContaining(['openui', 'intelligentui', 'ui']))

    // The core stands on its own: no plugin registration intervenes.
    expect(claims().filter(c => c.id.includes(':') || c.id.startsWith('aero'))).toEqual([])
  })

  it('draws ::openui and ::intelligentui on the same surface', async () => {
    mountCore()

    const alias = render(<TranscriptDirectiveLeaf text={'::openui{title="Pilih" options="Satu|Dua"}'} />)

    await waitFor(() => expect(alias.container.querySelector('[data-openui-stub]')).not.toBeNull(), { timeout: 20000 })
    expect(alias.container.querySelector('[data-intelligent-ui="surface"]')).not.toBeNull()

    const canonical = render(<TranscriptDirectiveLeaf text={'::intelligentui{title="Pilih" options="Satu|Dua"}'} />)

    await waitFor(() => expect(canonical.container.querySelector('[data-openui-stub]')).not.toBeNull(), {
      timeout: 20000
    })
    expect(canonical.container.querySelector('[data-intelligent-ui="surface"]')).not.toBeNull()

    // One product surface for both names: neither draws a second one.
    expect(alias.container.querySelector('[data-openui="surface"]')).toBeNull()
    expect(canonical.container.querySelector('[data-openui="surface"]')).toBeNull()
  })
})
