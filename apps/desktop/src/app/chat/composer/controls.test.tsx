import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { atom } from 'nanostores'
import { afterEach, describe, expect, it, vi } from 'vitest'

import type { ChatBarState } from '@/app/chat/composer/types'
import { I18nProvider } from '@/i18n'
import { $hudMode } from '@/store/hud'
import { applyWakeStartResult, applyWakeStatus, resetWakeWordState } from '@/store/wake-word'

import { ComposerControls } from './controls'

vi.mock('./model-pill', () => ({ ModelPill: () => null }))

const state: ChatBarState = {
  model: { canSwitch: false, model: '', provider: '' },
  tools: { enabled: false, label: '' },
  voice: { active: false, enabled: false }
}

function renderControls(overrides: Partial<React.ComponentProps<typeof ComposerControls>> = {}) {
  return render(
    <I18nProvider configClient={null} initialLocale="en">
      <ComposerControls
        autoSpeak={false}
        busy={false}
        busyAction="stop"
        canSubmit={true}
        conversation={{
          active: false,
          levelStore: atom(0),
          muted: false,
          onEnd: vi.fn(),
          onStart: vi.fn(),
          onStopTurn: vi.fn(),
          onToggleMute: vi.fn(),
          status: 'idle'
        }}
        disabled={false}
        hasComposerPayload={true}
        onQueue={vi.fn()}
        onToggleAutoSpeak={vi.fn()}
        state={state}
        {...overrides}
      />
    </I18nProvider>
  )
}

async function expectShortcutTooltip(label: string, shortcut: string) {
  fireEvent.pointerMove(screen.getByLabelText(label), { pointerType: 'mouse' })

  const tooltip = await screen.findByRole('tooltip')

  expect(tooltip.textContent).toContain(label)
  expect(tooltip.textContent).toContain(shortcut)
}

afterEach(() => {
  cleanup()
  $hudMode.set(false)
})

describe('voice controls', () => {
  it('keeps voice settings available without exposing Dictate or adding another live-voice action', async () => {
    renderControls()

    expect(screen.getByLabelText('Voice')).toBeTruthy()
    expect(screen.queryByLabelText('Voice dictation')).toBeNull()
    expect(screen.queryByLabelText('Dictate')).toBeNull()

    fireEvent.pointerDown(screen.getByRole('button', { name: 'Voice' }), { button: 0, ctrlKey: false })
    expect(await screen.findByRole('menuitemcheckbox', { name: 'Read replies aloud' })).toBeTruthy()
    expect(screen.queryByRole('menuitem', { name: 'Start voice conversation' })).toBeNull()
    expect(screen.queryByRole('menuitemcheckbox', { name: /dictation/i })).toBeNull()
  })

  it('keeps one Voice menu in HUD mode without a Dictate action', () => {
    $hudMode.set(true)
    renderControls()

    expect(screen.getByLabelText('Voice')).toBeTruthy()
    expect(screen.queryByLabelText('Voice dictation')).toBeNull()
    expect(screen.queryByLabelText('Stop dictation')).toBeNull()
    expect(screen.getByLabelText('Reset HUD size and position')).toBeTruthy()
    expect(screen.getByLabelText('Exit HUD mode')).toBeTruthy()
  })
})

// A tile can be narrower than the controls cost, and the row is inside an
// overflow-hidden surface — so anything that doesn't fold gets clipped off the
// right edge, send button first. The ladder keeps going past `stacked`: voice
// folds into the same menu the HUD uses, then the model pill drops. Send is
// the last thing standing.
describe('narrow tiles', () => {
  it('keeps voice options in one menu without exposing Dictate', () => {
    renderControls()

    expect(screen.getByLabelText('Voice')).toBeTruthy()
    expect(screen.queryByLabelText('Voice dictation')).toBeNull()
    expect(screen.queryByLabelText('Dictate')).toBeNull()
    expect(screen.queryByLabelText('Exit HUD mode')).toBeNull()
  })

  it('keeps Send at the tightest width, with everything else dropped', () => {
    renderControls({ minimal: true })

    expect(screen.getByLabelText('Send')).toBeTruthy()
    expect(screen.queryByLabelText('Voice')).toBeNull()
  })

  it('keeps Stop reachable mid-turn at the tightest width', () => {
    renderControls({ busy: true, busyAction: 'stop', hasComposerPayload: false, minimal: true })

    expect(screen.getByLabelText('Stop')).toBeTruthy()
  })
})

describe('ComposerControls shortcut tooltips', () => {
  it('labels busy Send with the effective configured action', async () => {
    renderControls({ busy: true, busyAction: 'steer' })

    await expectShortcutTooltip('Steer the current run', '↵')
  })

  // A reply paused for its continuation holds a send in the queue, even while the
  // backend restarts and the composer is otherwise disabled.
  it('keeps Send usable while disabled when a send would be held for a paused reply', () => {
    renderControls({ disabled: true, sendWhileDisabled: true })

    expect((screen.getByLabelText('Send') as HTMLButtonElement).disabled).toBe(false)
  })

  it('disables Send while disabled otherwise', () => {
    renderControls({ disabled: true })

    expect((screen.getByLabelText('Send') as HTMLButtonElement).disabled).toBe(true)
  })

  it('shows Stop only when the composer is empty mid-turn', async () => {
    renderControls({ busy: true, busyAction: 'stop', canSubmit: true, hasComposerPayload: false })

    await expectShortcutTooltip('Stop', '↵')
  })

  it('answers a waiting classic setup card with Send and offers no Queue', () => {
    renderControls({ busy: true, busyAction: 'queue', cardWaiting: true, hasComposerPayload: true })

    expect(screen.getByLabelText('Send')).toBeTruthy()
    expect(screen.queryByLabelText('Stop')).toBeNull()
    expect(screen.queryByLabelText('Queue message')).toBeNull()
  })

  it('keeps Stop enabled while a classic setup card waits and the draft is empty', () => {
    renderControls({ busy: true, busyAction: 'stop', canSubmit: true, cardWaiting: true, hasComposerPayload: false })

    expect(screen.getByLabelText('Stop').hasAttribute('disabled')).toBe(false)
  })

  it('shows Ctrl+Enter for Queue as the secondary mid-turn action', async () => {
    renderControls({ busy: true, busyAction: 'interrupt' })

    await expectShortcutTooltip('Queue message', 'Ctrl+↵')
  })

  it('hides Queue while idle even if the composer has a payload', () => {
    renderControls({ busy: false, busyAction: 'queue', hasComposerPayload: true })

    expect(screen.queryByLabelText('Queue message')).toBeNull()
    expect(screen.getByLabelText('Send')).toBeTruthy()
  })
})

describe('redesigned composer footer', () => {
  it('keeps an empty Send disabled and voice conversation available through the mic menu', () => {
    const onStart = vi.fn()
    renderControls({
      canSubmit: false,
      hasComposerPayload: false,
      minimal: true,
      redesigned: true,
      conversation: {
        active: false,
        levelStore: atom(0),
        muted: false,
        onEnd: vi.fn(),
        onStart,
        onStopTurn: vi.fn(),
        onToggleMute: vi.fn(),
        status: 'idle'
      }
    })

    expect((screen.getByRole('button', { name: 'Send' }) as HTMLButtonElement).disabled).toBe(true)
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Voice' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Start voice conversation' }))
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('keeps queue separate from submit and exposes Stop when the draft empties', () => {
    const onQueue = vi.fn()
    renderControls({ busy: true, busyAction: 'interrupt', onQueue, redesigned: true })
    fireEvent.click(screen.getByRole('button', { name: 'Queue message' }))
    expect(onQueue).toHaveBeenCalledTimes(1)
    expect(screen.getByRole('button', { name: 'Redirect the current run' }).getAttribute('type')).toBe('submit')
    cleanup()

    renderControls({ busy: true, hasComposerPayload: false, minimal: true, redesigned: true })
    expect(screen.getByRole('button', { name: 'Stop' }).getAttribute('type')).toBe('submit')
    expect((screen.getByRole('button', { name: 'Stop' }) as HTMLButtonElement).disabled).toBe(false)
  })
})

describe('the classic row and the voice menu', () => {
  const conversationWith = (onStart: () => void) => ({
    active: false,
    levelStore: atom(0),
    muted: false,
    onEnd: vi.fn(),
    onStart,
    onStopTurn: vi.fn(),
    onToggleMute: vi.fn(),
    status: 'idle' as const
  })

  it('keeps one entry point in a folded row: the primary button starts the conversation', () => {
    const onStart = vi.fn()
    renderControls({
      canSubmit: false,
      conversation: conversationWith(onStart),
      foldVoice: true,
      hasComposerPayload: false
    })

    // The menu no longer repeats what the primary button already does.
    expect(screen.queryByRole('menuitem', { name: 'Start voice conversation' })).toBeNull()
    fireEvent.click(screen.getByRole('button', { name: 'Start voice conversation' }))
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('offers Talk in the menu once the draft is filled and that slot holds Send', () => {
    const onStart = vi.fn()
    renderControls({
      canSubmit: true,
      conversation: conversationWith(onStart),
      foldVoice: true,
      hasComposerPayload: true
    })

    expect(screen.queryByRole('button', { name: 'Start voice conversation' })).toBeNull()
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Voice' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Start voice conversation' }))
    expect(onStart).toHaveBeenCalledTimes(1)
  })

  it('offers Talk in the menu on a busy turn with an empty draft, and it starts the conversation', () => {
    const onStart = vi.fn()
    renderControls({
      busy: true,
      canSubmit: false,
      conversation: conversationWith(onStart),
      foldVoice: true,
      hasComposerPayload: false
    })

    // An empty draft puts voice on the primary button, but a running turn takes that
    // slot for Stop: the menu is the only way left to start talking, so it has to work.
    fireEvent.pointerDown(screen.getByRole('button', { name: 'Voice' }), { button: 0, ctrlKey: false })
    fireEvent.click(screen.getByRole('menuitem', { name: 'Start voice conversation' }))

    expect(onStart).toHaveBeenCalledTimes(1)
  })
})

describe('wake-word ear visibility', () => {
  afterEach(() => {
    resetWakeWordState()
  })

  const findEar = async () => {
    fireEvent.pointerDown(screen.getByRole('button', { name: /Voice|Wake word:/ }), { button: 0, ctrlKey: false })

    return screen.findByRole('menuitemcheckbox', { name: /Wake word:/ })
  }

  it('stays reachable during a busy agent turn', async () => {
    applyWakeStatus({ available: true, enabled: true, listening: true, phrase: 'hey hermes' })
    renderControls({ busy: true, busyAction: 'stop' })

    expect((await findEar()).getAttribute('aria-checked')).toBe('true')
  })

  it('stays reachable (enabled in config) even when a start was refused', async () => {
    applyWakeStatus({ available: true, enabled: true, listening: false, phrase: 'hey hermes' })
    // Transient refusal marks available false but enabled keeps it mounted.
    applyWakeStartResult({ hint: 'mic busy', reason: 'unavailable', started: false })
    renderControls()

    expect((await findEar()).getAttribute('aria-checked')).toBe('false')
  })

  it('stays reachable (never hides) even when unavailable and not enabled', async () => {
    applyWakeStatus({ available: false, enabled: false, listening: false, phrase: 'hey hermes' })
    applyWakeStartResult({ hint: 'run `hermes tools` (Voice section)', reason: 'unavailable', started: false })
    renderControls()

    // The ear ALWAYS shows so the user can click to enable; a refused start
    // never hides the control.
    expect((await findEar()).getAttribute('aria-disabled')).not.toBe('true')
  })

  it('shows a disabled paused ear inside the voice-conversation pill', () => {
    applyWakeStatus({ available: true, enabled: true, listening: true, phrase: 'hey hermes' })
    renderControls({
      conversation: {
        active: true,
        levelStore: atom(0),
        muted: false,
        onEnd: vi.fn(),
        onStart: vi.fn(),
        onStopTurn: vi.fn(),
        onToggleMute: vi.fn(),
        status: 'listening'
      }
    })

    const ear = screen.getByLabelText('Wake word: "hey hermes" — paused during voice chat')
    expect((ear as HTMLButtonElement).disabled).toBe(true)
  })
})
