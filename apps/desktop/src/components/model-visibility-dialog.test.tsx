import type { ModelOptionsResult } from '@hermes/shared'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { ConfirmHost } from '@/components/confirm-host'
import { I18nProvider } from '@/i18n'
import { $confirmRequest } from '@/store/confirm'
import { $customModels } from '@/store/custom-models'
import { $knownModels, $visibleModels, modelVisibilityKey, setVisibleModels } from '@/store/model-visibility'
import { stubResizeObserver } from '@/test/jsdom'

import { ModelVisibilityDialog } from './model-visibility-dialog'

vi.mock('@/lib/model-options', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  requestModelOptions: vi.fn()
}))

import { modelOptionsQueryKey, requestModelOptions } from '@/lib/model-options'

stubResizeObserver()

const OPTIONS: ModelOptionsResult = {
  providers: [
    { authenticated: true, models: ['gpt-5.5', 'gpt-6'], name: 'OpenAI Codex', slug: 'openai-codex' },
    { authenticated: true, models: ['qwen3-coder'], name: 'Qwen', slug: 'qwen' }
  ]
}

function renderDialog(onOpenChange: (open: boolean) => void = () => {}) {
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } })
  const utils = render(
    <QueryClientProvider client={client}>
      <I18nProvider>
        <ModelVisibilityDialog onOpenChange={onOpenChange} onOpenProviders={() => {}} open />
        <ConfirmHost />
      </I18nProvider>
    </QueryClientProvider>
  )

  return { ...utils, client }
}

const isShown = async (label: RegExp) =>
  (await screen.findByRole('switch', { name: label })).getAttribute('aria-checked') === 'true'

beforeEach(() => {
  window.localStorage.clear()
  $customModels.set([])
  $visibleModels.set(null)
  $knownModels.set(null)
  vi.mocked(requestModelOptions).mockResolvedValue(OPTIONS)
})

afterEach(() => {
  cleanup()
  $confirmRequest.set(null)
  vi.clearAllMocks()
})

describe('Edit Models reset', () => {
  it('restores the default shortlist when a model is stuck hidden by the known snapshot', async () => {
    // A curation saved while the snapshot machinery was live: gpt-6 was listed
    // when the user kept gpt-5.5 and switched it off, so the snapshot counts it
    // as judged and the default rule never re-admits it — the dialog shows it
    // switched off with no per-model way back that survives a catalog change.
    setVisibleModels(new Set([modelVisibilityKey('openai-codex', 'gpt-5.5')]), OPTIONS.providers!)

    renderDialog()

    expect(await isShown(/gpt-6/i)).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: /reset to defaults/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^reset$/i }))

    await waitFor(async () => expect(await isShown(/gpt-6/i)).toBe(true))
    expect(await isShown(/gpt-5\.5/i)).toBe(true)
    expect(window.localStorage.getItem('hermes.desktop.visible-models')).toBeNull()
    expect(window.localStorage.getItem('hermes.desktop.known-models')).toBeNull()
  })

  it('keeps the user’s choices when the reset is cancelled', async () => {
    setVisibleModels(new Set([modelVisibilityKey('openai-codex', 'gpt-5.5')]), OPTIONS.providers!)

    renderDialog()
    await isShown(/gpt-6/i)

    fireEvent.click(screen.getByRole('button', { name: /reset to defaults/i }))
    fireEvent.click(await screen.findByRole('button', { name: /cancel/i }))

    await waitFor(() => expect($confirmRequest.get()).toBeNull())
    expect(await isShown(/gpt-6/i)).toBe(false)
  })

  it('keeps a custom model stored and switched on where the defaults would hide it', async () => {
    // An aggregator row defaults to its featured shortlist; the typed id is
    // appended after the catalog, so the bare default rule would hide it.
    vi.mocked(requestModelOptions).mockResolvedValue({
      providers: [
        {
          authenticated: true,
          featured_models: ['openai/gpt-6'],
          models: ['openai/gpt-5', 'openai/gpt-6', 'anthropic/claude-x'],
          name: 'OpenRouter',
          slug: 'openrouter'
        }
      ]
    })
    $customModels.set([{ model: 'acme/model-x', provider: 'openrouter' }])
    $visibleModels.set(new Set([modelVisibilityKey('openrouter', 'acme/model-x')]))
    // Pre-seed the known snapshot: with it null, seedKnownModels adoption
    // would re-admit gpt-6 as a not-yet-judged default before the reset.
    $knownModels.set(
      new Set([modelVisibilityKey('openrouter', 'acme/model-x'), modelVisibilityKey('openrouter', 'openai/gpt-6')])
    )

    renderDialog()

    expect(await isShown(/gpt-6/i)).toBe(false)

    fireEvent.click(screen.getByRole('button', { name: /reset to defaults/i }))
    fireEvent.click(await screen.findByRole('button', { name: /^reset$/i }))

    await waitFor(async () => expect(await isShown(/gpt-6/i)).toBe(true))
    // The custom row's <label> also wraps its remove button, so its switch has
    // no accessible name of its own; find it through the row instead.
    const customRow = screen.getByText('Model X').closest('label')!
    expect(within(customRow).getByRole('switch').getAttribute('aria-checked')).toBe('true')
    expect(screen.getByRole('button', { name: /remove custom model/i })).toBeTruthy()
    expect($customModels.get()).toEqual([{ model: 'acme/model-x', provider: 'openrouter' }])
  })

  it('offers no reset while the list is still the default', async () => {
    renderDialog()

    expect(await isShown(/gpt-6/i)).toBe(true)
    expect(screen.queryByRole('button', { name: /reset to defaults/i })).toBeNull()
  })

  it('does not offer reset before the provider catalog has loaded', () => {
    $visibleModels.set(new Set([modelVisibilityKey('openai-codex', 'gpt-5.5')]))
    vi.mocked(requestModelOptions).mockReturnValue(new Promise(() => {}))

    renderDialog()

    expect(screen.queryByRole('button', { name: /reset to defaults/i })).toBeNull()
  })
})

describe('Edit Models search and keyboard', () => {
  const searchField = () => screen.getByRole('textbox', { name: /search models/i })

  it('filters the list and explains an empty result', async () => {
    renderDialog()
    await isShown(/gpt-6/i)

    fireEvent.change(searchField(), { target: { value: 'qwen' } })

    expect(screen.queryByRole('switch', { name: /gpt-6/i })).toBeNull()
    expect(screen.getByRole('switch', { name: /qwen/i })).toBeTruthy()

    fireEvent.change(searchField(), { target: { value: 'zzzz' } })

    expect(screen.getByText(/no models match/i)).toBeTruthy()
    expect(screen.queryByRole('switch', { name: /qwen/i })).toBeNull()
  })

  it('toggles the highlighted row from the search field', async () => {
    renderDialog()
    await isShown(/gpt-5\.5/i)

    const field = searchField()
    fireEvent.keyDown(field, { key: 'ArrowDown' })
    fireEvent.keyDown(field, { key: 'Enter' })

    await waitFor(() =>
      expect(screen.getByRole('switch', { name: /gpt-5\.5/i }).getAttribute('aria-checked')).toBe('false')
    )
  })

  it('uses the shared loader while the catalog loads, not placeholder rows', () => {
    vi.mocked(requestModelOptions).mockReturnValue(new Promise(() => {}))

    renderDialog()

    // DESIGN.md: `Loader` is the one loading look, and the literal text "Loading…" never ships.
    expect(screen.getByRole('status')).toBeTruthy()
    expect(screen.queryByText(/loading…/i)).toBeNull()
  })
})

describe('Edit Models keyboard and failure paths', () => {
  const searchField = () => screen.getByRole('textbox', { name: /search models/i })
  // The dialog portals out of RTL's container and `document` is lint-banned in
  // tests; the live span sits beside the search field.
  const liveText = () => searchField().parentElement?.querySelector('[aria-live="polite"]')?.textContent ?? ''

  it('moves the highlight from the search field with Home and End', async () => {
    renderDialog()
    await isShown(/gpt-5\.5/i)

    const field = searchField()
    const switches = screen.getAllByRole('switch')
    const last = switches[switches.length - 1]
    const before = last.getAttribute('aria-checked')

    fireEvent.keyDown(field, { key: 'End' })
    fireEvent.keyDown(field, { key: 'Enter' })

    await waitFor(() => expect(last.getAttribute('aria-checked')).not.toBe(before))
  })

  it('types a space into a query instead of toggling the highlighted row', async () => {
    renderDialog()
    await isShown(/gpt-6/i)

    const field = searchField()
    fireEvent.keyDown(field, { key: 'ArrowDown' })

    const highlighted = screen.getByRole('switch', { name: /gpt-5\.5/i })
    const before = highlighted.getAttribute('aria-checked')

    fireEvent.keyDown(field, { key: ' ' })

    expect(highlighted.getAttribute('aria-checked')).toBe(before)

    fireEvent.change(field, { target: { value: 'openai ' } })

    expect((field as HTMLInputElement).value).toBe('openai ')
    expect(screen.getByRole('switch', { name: /gpt-5\.5/i }).getAttribute('aria-checked')).toBe(before)
    await waitFor(() =>
      expect(screen.getByRole('switch', { name: /gpt-6/i }).getAttribute('aria-checked')).toBe('true')
    )
  })

  it('lets a focused provider header keep its Enter instead of toggling the highlighted row', async () => {
    renderDialog()
    await isShown(/gpt-6/i)

    fireEvent.keyDown(searchField(), { key: 'ArrowDown' })

    const highlighted = screen.getByRole('switch', { name: /gpt-5\.5/i })
    const before = highlighted.getAttribute('aria-checked')

    fireEvent.keyDown(screen.getByRole('button', { name: /openai codex/i }), { key: 'Enter' })

    await waitFor(() => expect(highlighted.getAttribute('aria-checked')).toBe(before))
  })

  it('lets a focused switch keep its Space instead of toggling the highlighted row', async () => {
    renderDialog()
    await isShown(/gpt-6/i)

    fireEvent.keyDown(searchField(), { key: 'ArrowDown' })

    const highlighted = screen.getByRole('switch', { name: /gpt-5\.5/i })
    const before = highlighted.getAttribute('aria-checked')
    const otherRow = screen.getByRole('switch', { name: /qwen/i })
    const otherBefore = otherRow.getAttribute('aria-checked')

    fireEvent.keyDown(otherRow, { key: ' ' })

    expect(highlighted.getAttribute('aria-checked')).toBe(before)
    expect(otherRow.getAttribute('aria-checked')).toBe(otherBefore)
  })

  it('still toggles the highlighted row on Space from the list surface', async () => {
    renderDialog()
    await isShown(/gpt-6/i)

    fireEvent.keyDown(searchField(), { key: 'ArrowDown' })

    const highlighted = screen.getByRole('switch', { name: /gpt-5\.5/i })
    const before = highlighted.getAttribute('aria-checked')
    const rowSurface = highlighted.closest('div')

    expect(rowSurface).toBeTruthy()
    fireEvent.keyDown(rowSurface!, { key: ' ' })

    await waitFor(() => expect(highlighted.getAttribute('aria-checked')).not.toBe(before))
  })

  it('clears the query on Escape before it closes the dialog', async () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    await isShown(/gpt-6/i)

    const field = searchField()
    fireEvent.change(field, { target: { value: 'qwen' } })
    fireEvent.keyDown(field, { key: 'Escape' })

    expect((field as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('switch', { name: /gpt-6/i })).toBeTruthy()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)
  })

  it('clears the query on Escape from a footer button instead of closing the dialog', async () => {
    const onOpenChange = vi.fn()
    renderDialog(onOpenChange)
    await isShown(/gpt-6/i)

    const field = searchField()
    fireEvent.change(field, { target: { value: 'qwen' } })
    const footerButton = screen.getByRole('button', { name: /add provider/i })
    fireEvent.keyDown(footerButton, { key: 'Escape' })

    expect((field as HTMLInputElement).value).toBe('')
    expect(screen.getByRole('switch', { name: /gpt-6/i })).toBeTruthy()
    expect(onOpenChange).not.toHaveBeenCalledWith(false)

    fireEvent.keyDown(footerButton, { key: 'Escape' })

    expect(onOpenChange).toHaveBeenCalledWith(false)
  })

  it('does not move the highlight on arrows from a footer button', async () => {
    renderDialog()
    await isShown(/gpt-6/i)

    fireEvent.keyDown(screen.getByRole('button', { name: /add provider/i }), { key: 'ArrowDown' })

    expect(liveText()).toBe('')

    // The same key from the search field still steps the highlight.
    fireEvent.keyDown(searchField(), { key: 'ArrowDown' })
    expect(liveText()).toContain('GPT-5.5, OpenAI Codex, 1/3')
  })

  it('announces the active row in the live region while stepping from the search field', async () => {
    renderDialog()
    await isShown(/gpt-5\.5/i)

    const field = searchField()
    fireEvent.keyDown(field, { key: 'ArrowDown' })

    expect(liveText()).toMatch(/GPT-5\.5, OpenAI Codex, 1\/3/)
    expect(
      screen
        .getByRole('switch', { name: /gpt-5\.5/i })
        .closest('label')
        ?.getAttribute('data-kb-active')
    ).not.toBeNull()
    // No combobox/listbox ownership to hang aria-activedescendant on; the live
    // region above carries the announcement instead.
    expect(field.getAttribute('aria-activedescendant')).toBeNull()
    expect(
      screen
        .getByRole('switch', { name: /gpt-5\.5/i })
        .closest('label')
        ?.getAttribute('id')
    ).toBeNull()

    fireEvent.keyDown(field, { key: 'ArrowDown' })

    expect(liveText()).toMatch(/GPT-6, OpenAI Codex, 2\/3/)
  })

  it('gives the switch its model name alone, without row price pollution', async () => {
    vi.mocked(requestModelOptions).mockResolvedValue({
      providers: [
        {
          authenticated: true,
          models: ['gpt-5.5', 'gpt-6'],
          name: 'OpenAI Codex',
          pricing: { 'gpt-6': { free: false, input: '$3', output: '$15' } },
          slug: 'openai-codex'
        },
        { authenticated: true, models: ['qwen3-coder'], name: 'Qwen', slug: 'qwen' }
      ]
    })

    renderDialog()
    expect(await isShown(/gpt-6/i)).toBe(true)
    expect(screen.getByRole('switch', { name: 'GPT-6' })).toBeTruthy()
  })

  it('warns that a background refresh failed while keeping the cached catalog, and recovers on retry', async () => {
    vi.mocked(requestModelOptions).mockResolvedValueOnce(OPTIONS)
    vi.mocked(requestModelOptions).mockRejectedValue(new Error('gateway unreachable'))

    const { client } = renderDialog()
    await isShown(/gpt-6/i)

    // refetchQueries only induces the background failure deterministically; the
    // banner's own Retry button is the wiring under test below.
    await act(async () => {
      await client.refetchQueries({ queryKey: modelOptionsQueryKey('default', undefined, undefined) }).catch(() => {})
    })

    expect(await screen.findByText(/refresh models/i)).toBeTruthy()
    expect(screen.getByRole('switch', { name: /gpt-6/i })).toBeTruthy()

    vi.mocked(requestModelOptions).mockResolvedValue(OPTIONS)
    const before = vi.mocked(requestModelOptions).mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /retry/i }))

    await waitFor(() => expect(vi.mocked(requestModelOptions).mock.calls.length).toBeGreaterThan(before))
    await waitFor(() => expect(screen.queryByText(/refresh models/i)).toBeNull())
    expect(screen.getByRole('switch', { name: /gpt-6/i })).toBeTruthy()
  })

  it('reflects known-model adoption in the switches without a new stored set', async () => {
    // Stored set curated openai-codex to gpt-5.5 only. gpt-6 is absent from
    // stored and known, so the default rule admits it as new — until adoption
    // records it as judged, which flips it off with stored/providers unchanged.
    $visibleModels.set(new Set([modelVisibilityKey('openai-codex', 'gpt-5.5')]))
    $knownModels.set(new Set([modelVisibilityKey('openai-codex', 'gpt-5.5')]))

    renderDialog()

    expect(await isShown(/gpt-6/i)).toBe(true)

    act(() => {
      $knownModels.set(
        new Set([modelVisibilityKey('openai-codex', 'gpt-5.5'), modelVisibilityKey('openai-codex', 'gpt-6')])
      )
    })

    await waitFor(() =>
      expect(screen.getByRole('switch', { name: /gpt-6/i }).getAttribute('aria-checked')).toBe('false')
    )
  })

  it('shows the shared error state and retries the catalog request', async () => {
    vi.mocked(requestModelOptions).mockRejectedValue(new Error('gateway unreachable'))

    renderDialog()

    expect(await screen.findByText(/could not load/i)).toBeTruthy()

    const before = vi.mocked(requestModelOptions).mock.calls.length
    fireEvent.click(screen.getByRole('button', { name: /retry/i }))

    await waitFor(() => expect(vi.mocked(requestModelOptions).mock.calls.length).toBeGreaterThan(before))
  })
})
