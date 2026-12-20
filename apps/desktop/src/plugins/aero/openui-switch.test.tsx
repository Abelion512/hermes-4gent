// @vitest-environment jsdom
import { act, cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { TranscriptDirectiveLeaf } from '@/components/assistant-ui/transcript-directive'
import { createPluginContext } from '@/contrib/plugin'
import { openuiEnabled, setOpenuiEnabled } from '@/openui/openui-surface'

import plugin from './plugin'

/**
 * The switch, both ways, through the real transcript leaf: OpenUI draws the
 * card, Default puts Hermes's own card back, and neither direction needs a
 * reload. The `::openui` and `::intelligentui` directives are OpenUI-only, so
 * their Default is the directive's own words.
 */
const CHOICE = '::ui{version="1" id="switch-choice" kind="choice" title="Pilih" options="Satu|Dua"}'
const OPENUI_ONLY = '::openui{version="1" id="switch-openui" title="Pilih" options="Satu|Dua"}'
const GALLERY = '::intelligentui{gallery="layout"}'

const disposers: Array<() => void> = []

const mount = () => plugin.register(createPluginContext('aero', dispose => disposers.push(dispose)))

afterEach(() => {
  disposers.splice(0).forEach(dispose => dispose())
  cleanup()
})

beforeEach(() => {
  localStorage.clear()
})

describe('::ui follows the switch', () => {
  it('draws the OpenUI card, and the Aero card the moment Default is picked', async () => {
    setOpenuiEnabled(true)
    mount()

    const { container } = render(<TranscriptDirectiveLeaf text={CHOICE} />)

    await waitFor(() => expect(container.querySelector('[data-aero-openui="card"]')).not.toBeNull(), { timeout: 20000 })

    act(() => setOpenuiEnabled(false))

    await waitFor(() => expect(container.querySelector('[data-aero-openui="card"]')).toBeNull())
    expect(container.querySelector('[data-aero-row="choice"]')).not.toBeNull()

    act(() => setOpenuiEnabled(true))

    await waitFor(() => expect(container.querySelector('[data-aero-openui="card"]')).not.toBeNull(), { timeout: 20000 })
  })
})

describe('::openui is OpenUI-only', () => {
  it('draws the OpenUI surface, and its own words once Default is picked', async () => {
    setOpenuiEnabled(true)
    mount()

    const { container } = render(<TranscriptDirectiveLeaf text={OPENUI_ONLY} />)

    await waitFor(() => expect(container.querySelector('[data-aero-openui="surface"]')).not.toBeNull(), {
      timeout: 20000
    })

    act(() => setOpenuiEnabled(false))

    await waitFor(() => expect(container.querySelector('[data-aero-openui="surface"]')).toBeNull())
    expect(container.textContent).toContain(OPENUI_ONLY)
  })

  it('is not claimed at all when the app boots with Default', () => {
    setOpenuiEnabled(false)
    mount()

    const { container } = render(<TranscriptDirectiveLeaf text={OPENUI_ONLY} />)

    expect(container.querySelector('[data-aero-openui]')).toBeNull()
    expect(container.innerHTML).toBe('')
  })
})

describe('the gallery follows the same switch', () => {  it('draws the gallery, and stops drawing it when Default is picked', async () => {
    setOpenuiEnabled(true)
    mount()

    const { container } = render(<TranscriptDirectiveLeaf text={GALLERY} />)

    await waitFor(() => expect(container.querySelector('[data-aero-intelligent-ui="gallery"]')).not.toBeNull(), {
      timeout: 20000
    })

    act(() => setOpenuiEnabled(false))

    await waitFor(() => expect(container.querySelector('[data-aero-intelligent-ui="gallery"]')).toBeNull())
    expect(container.textContent).toContain(GALLERY)
  })
})

describe('the switch keeps one source of truth', () => {
  it('goes back to the default once storage is cleared, not to the last flip', () => {
    // Storage took the write, so storage is the answer: a copy kept beside it would
    // outvote the clear and leak the previous test's choice into the next one.
    setOpenuiEnabled(false)
    expect(openuiEnabled()).toBe(false)

    localStorage.clear()
    expect(openuiEnabled()).toBe(true)
  })

  it('keeps the words of a directive it cannot draw instead of an empty slot', () => {
    setOpenuiEnabled(true)
    mount()

    const undrawable = '::openui{version="1" id="switch-undrawable"}'
    const { container } = render(<TranscriptDirectiveLeaf text={undrawable} />)

    expect(container.querySelector('[data-aero-fallback="openui"]')?.textContent).toBe(undrawable)
  })
})
