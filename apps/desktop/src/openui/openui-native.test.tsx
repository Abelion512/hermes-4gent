// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import { TranscriptDirectiveLeaf } from '@/components/assistant-ui/transcript-directive'
import { createPluginContext } from '@/contrib/plugin'
import { registry } from '@/contrib/registry'
import { TRANSCRIPT_DIRECTIVE_AREA, type TranscriptDirectiveContribution } from '@/lib/transcript-directives'

import plugin from '../plugins/aero/plugin'

import { NATIVE_OPENUI_ORDER, NATIVE_UI_ORDER, openUiNativeContributions } from './openui-native'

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

const mountAero = () => plugin.register(createPluginContext('aero', dispose => disposers.push(dispose)))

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

describe('OpenUI with the aero plugin installed', () => {
  it('answers each name exactly once, with the core owning the OpenUI-only ones', () => {
    mountCore()
    mountAero()

    // `claimFor` takes the first contribution in area order, so the winner is the
    // single answer per name even when a second claim sits behind it.
    expect(claims().find(c => c.name === 'openui')?.id).toBe('transcript.openui')
    expect(claims().find(c => c.name === 'intelligentui')?.id).toBe('transcript.intelligent-ui')
  })

  it('keeps the plugin card design for ::ui, so Aero stays the design layer', () => {
    mountCore()
    mountAero()

    // The plugin's `ui` wins on order; the core's plain card is the fallback for
    // a page without the plugin, so it sits behind every plugin-sourced claim.
    expect(claims().find(c => c.name === 'ui')?.id).toBe('aero:ui.directive')
    expect(NATIVE_UI_ORDER).toBeGreaterThan(0)
    expect(NATIVE_OPENUI_ORDER).toBeLessThan(0)
  })
})
