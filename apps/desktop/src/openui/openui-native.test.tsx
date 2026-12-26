// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TranscriptDirectiveLeaf } from '@/components/assistant-ui/transcript-directive'
import { registry } from '@/contrib/registry'
import { TRANSCRIPT_DIRECTIVE_AREA, type TranscriptDirectiveContribution } from '@/lib/transcript-directives'

import { openUiNativeContributions } from './openui-native'

/** OpenUI is native: no plugin installed, no flag, and the card still draws. */
vi.mock('@openuidev/react-lang', async () => {
  const { createElement } = await import('react')

  return {
    Renderer: (props: { response: string }) => createElement('div', { 'data-openui-stub': props.response })
  }
})

vi.mock('@openuidev/react-ui/genui-lib', () => ({ openuiChatLibrary: { root: 'Card' } }))

const disposers: Array<() => void> = []

const claims = (): Array<{ id: string; name: string }> =>
  registry.getArea(TRANSCRIPT_DIRECTIVE_AREA).map(c => ({
    id: c.id,
    name: (c.data as TranscriptDirectiveContribution).name
  }))

/** The core's own registration, the way `app/contrib/controller.tsx` does it at boot. */
const mountCore = () => disposers.push(registry.registerMany(openUiNativeContributions))

afterEach(() => {
  disposers.splice(0).forEach(dispose => dispose())
  cleanup()
})

describe('OpenUI with no plugin installed', () => {
  it('claims ::openui, ::intelligentui and ::ui from the core alone', () => {
    mountCore()

    expect(claims().map(c => c.name)).toEqual(expect.arrayContaining(['openui', 'intelligentui', 'ui']))

    // Nothing from a plugin is in the registry: this is the core drawing cards on
    // a page where Aero was never installed, not the same core behind a flag.
    expect(claims().filter(c => c.id.includes(':') || c.id.startsWith('aero'))).toEqual([])
  })

  it('draws a ::openui card through the real transcript leaf', async () => {
    mountCore()

    const { container } = render(<TranscriptDirectiveLeaf text={'::openui{title="Pilih" options="Satu|Dua"}'} />)

    await waitFor(() => expect(container.querySelector('[data-openui-stub]')).not.toBeNull(), { timeout: 20000 })
  })

  it('leaves the directive as prose once the hidden door is closed', () => {
    window.history.replaceState({}, '', '/?openui=0')
    mountCore()

    expect(claims().map(c => c.name)).not.toContain('openui')

    window.history.replaceState({}, '', '/')
  })
})
