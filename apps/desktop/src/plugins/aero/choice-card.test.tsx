// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import aero from './aero-baseline.mjs'

// The baseline imports only these three names from the SDK; mocking them keeps the
// suite off the desktop's whole module graph, exactly as the interaction suite does.
const { submit } = vi.hoisted(() => ({ submit: vi.fn(() => true) }))

vi.mock('@hermes/plugin-sdk', () => ({
  TRANSCRIPT_DIRECTIVE_AREA: 'transcript.directives',
  haptic: () => undefined,
  host: { composer: { submit } },
}))

/**
 * The choice card's visual contract, written before the implementation and kept
 * behavioural: each test names what the reader gets, not how the card is built.
 * The card is the first one on the theme's own surface, so it also carries the
 * rules that decide what a colour may be and which card may show progress.
 */
type Directive = { attrs: Record<string, string>; source: string; streaming: boolean; sessionId: string }

let renderDirective: ((props: Directive) => unknown) | undefined

// The mock only has to satisfy the SDK's registration shape; the types are not what these tests assert.
type RegisterArg = Parameters<typeof aero.register>[0]
aero.register({
  storage: { get: () => null, set: () => {} },
  register: (contribution: { data: { name: string; render: (props: Directive) => unknown } }) => {
    if (contribution.data.name === 'ui') {
      renderDirective = contribution.data.render
    }
  },
} as unknown as RegisterArg)

const card = (attrs: Record<string, string>) =>
  render(<>{renderDirective!({ attrs, source: '', streaming: false, sessionId: 'owner-A' })}</>)

const styleOf = (element: Element | null) => (element?.getAttribute('style') ?? '').replace(/\s+/g, ' ')

const options = (root: HTMLElement) => [...root.querySelectorAll('fieldset label')] as HTMLElement[]
const marks = (root: HTMLElement) => [...root.querySelectorAll('[data-tone-marker]')] as HTMLElement[]
const barTrack = (root: HTMLElement) => [...root.querySelectorAll('div')].find((element) => /height:\s*3px/.test(styleOf(element)))
const barFill = (root: HTMLElement) => barTrack(root)?.firstElementChild ?? null

beforeEach(() => {
  submit.mockClear()
})

afterEach(() => {
  cleanup()
})

describe('choice card: the chosen option is weight and ink, and nothing is drawn beside it', () => {
  it('draws no mark at all, picked or not', () => {
    const { container } = card({ version: '1', id: 'c1', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    expect(marks(container)).toHaveLength(0)
  })

  it('marks the pick with weight and full ink only', () => {
    const { container } = card({ version: '1', id: 'c2', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    fireEvent.click(options(container)[1].querySelector('input')!)
    const rows = [...container.querySelectorAll('[data-aero-row="choice"]')]
    const picked = rows.find(row => row.getAttribute('data-aero-selected') === 'true') as HTMLElement
    const other = rows.find(row => row.getAttribute('data-aero-selected') === 'false') as HTMLElement
    const label = (row: HTMLElement) => row.querySelector('[data-aero-label]') as HTMLElement

    expect(label(picked).getAttribute('style')).toContain('font-weight: 600')
    expect(label(picked).getAttribute('style')).toContain('var(--ui-text-primary')
    expect(label(other).getAttribute('style')).not.toContain('font-weight: 600')
    // no frame, no ground, no box: the row itself is untouched by the pick
    expect(styleOf(picked)).toContain('border: 0px')
    expect(styleOf(picked)).toContain('background: transparent')
    expect(picked.querySelector('[data-aero-box]')).toBeNull()
    expect(picked.querySelector('[data-aero-check]')).toBeNull()
  })

  it('moves the weight when the reader picks another option', () => {
    const { container } = card({ version: '1', id: 'c3', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    fireEvent.click(options(container)[0].querySelector('input')!)
    fireEvent.click(options(container)[1].querySelector('input')!)
    const rows = [...container.querySelectorAll('[data-aero-row="choice"]')]
    expect(rows[0].getAttribute('data-aero-selected')).toBe('false')
    expect(rows[1].getAttribute('data-aero-selected')).toBe('true')
    expect(rows[1].textContent).not.toContain('\u2713')
  })
})

describe('choice card: one primary action', () => {
  it('offers one 44px action that is words in full ink, with no frame and no fill', () => {
    const { container } = card({ version: '1', id: 'c4', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    const buttons = [...container.querySelectorAll('button')]
    expect(buttons).toHaveLength(1)
    // A blocked action is quiet ink; pick an option first so the live action is the one measured.
    fireEvent.click(options(container)[0].querySelector('input')!)
    const action = styleOf([...container.querySelectorAll('button')][0])
    expect(action).toContain('min-height: 44px')
    expect(action).toContain('var(--ui-text-primary')
    expect(action).toContain('border: 0px')
    expect(action).toContain('background: none')
    expect(action).not.toContain('999')
    expect(action).not.toContain('var(--portal-composer-cta-fill')
    // out of the list rhythm: 24px from the last row, three times the 8px between rows
    expect(action).toContain('margin-top: 24px')
  })

  it('sends the answer to the chat that owns the card', () => {
    const { container } = card({ version: '1', id: 'c5', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    fireEvent.click(options(container)[0].querySelector('input')!)
    fireEvent.click(container.querySelector('button')!)
    expect(submit).toHaveBeenCalledWith('owner-A', expect.stringContaining('Jawaban: Pilih - Satu'))
  })
})

describe('choice card: one metric for the sequence', () => {
  it('names the position and fills the bar to the same position', () => {
    const { container } = card({ version: '1', id: 'c6', kind: 'choice', title: 'Pilih', options: 'Satu|Dua', step: '2', of: '4' })
    expect(container.textContent).not.toMatch(/Pertanyaan \d+ dari \d+/)
    expect(styleOf(barFill(container))).toContain('width: 50%')
  })

  it('keeps the last question full rather than short of the end', () => {
    const { container } = card({ version: '1', id: 'c7', kind: 'choice', title: 'Pilih', options: 'Satu|Dua', step: '4', of: '4' })
    expect(container.textContent).not.toMatch(/Pertanyaan \d+ dari \d+/)
    expect(styleOf(barFill(container))).toContain('width: 100%')
  })

  it('shows no progress at all when the card stands alone', () => {
    const { container } = card({ version: '1', id: 'c8', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    expect(container.textContent).not.toMatch(/Pertanyaan \d+ dari \d+/)
    expect(barTrack(container)).toBeUndefined()
  })

  it('ignores a position that cannot exist', () => {
    const { container } = card({ version: '1', id: 'c9', kind: 'choice', title: 'Pilih', options: 'Satu|Dua', step: '5', of: '4' })
    expect(container.textContent).not.toMatch(/Pertanyaan \d+ dari \d+/)
  })
})

describe('choice card: colour comes from the theme', () => {
  it('names no hex colour anywhere in the card', () => {
    const { container } = card({ version: '1', id: 'c10', kind: 'choice', title: 'Pilih', options: 'Satu|Dua', step: '1', of: '3' })
    fireEvent.click(options(container)[0].querySelector('input')!)
    for (const element of [container, ...container.querySelectorAll('*')]) {
      expect(styleOf(element)).not.toMatch(/#[0-9a-fA-F]{3,8}\b/)
    }
  })

  it('paints the surface from the widget role, and draws no line of its own', () => {
    const { container } = card({ version: '1', id: 'c11', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    const surface = container.firstElementChild as HTMLElement
    expect(styleOf(surface)).toContain('var(--ui-widget-surface-background')
    // borderless is the base for the card and for a list row: the only line in the system is a table's
    expect(styleOf(surface)).not.toContain('var(--ui-stroke-secondary')
    expect(styleOf(options(container)[0])).not.toContain('var(--ui-stroke-secondary')
  })
})

/**
 * Fidelity: the card carries the model's words. It may never invent a value, reorder
 * the answer, reformat a number, or quietly drop the end of a sentence.
 */
const LONG_SENTENCE =
  'Menu keluarga malam ini perlu tempat yang tenang, kursi untuk enam orang, dan meja yang cukup lebar untuk dua anak kecil. ' +
  'Kalau bisa yang dekat jendela supaya anak-anak tidak bosan, dan yang tidak terlalu berisik supaya orang tua bisa mengobrol. ' +
  'Tolong pilih yang paling masuk untuk keadaan itu.'
const LONG_TITLE =
  'Makan malam keluarga besar akhir pekan ini di tempat yang tenang dan tidak berisik untuk enam orang dewasa dan dua anak'

describe('choice card: it carries the words it was given', () => {
  it('shows a long option in full, or marks where it was cut', () => {
    const { container } = card({ version: '1', id: 'f1', kind: 'choice', title: 'Pilih', options: `Pendek|${LONG_SENTENCE}` })
    const shown = container.textContent ?? ''
    const whole = shown.includes(LONG_SENTENCE)
    const marked = shown.includes(LONG_SENTENCE.slice(0, 40)) && shown.includes('\u2026')
    expect(whole || marked, `the long option is neither shown nor marked as cut: ${shown.slice(0, 200)}`).toBe(true)
  })

  it('marks a title that does not fit instead of cutting it silently', () => {
    const { container } = card({ version: '1', id: 'f2', kind: 'choice', title: LONG_TITLE, options: 'Satu|Dua' })
    const shown = container.textContent ?? ''
    const whole = shown.includes(LONG_TITLE)
    const marked = shown.includes(LONG_TITLE.slice(0, 30)) && shown.includes('\u2026')
    expect(whole || marked, `the long title lost its end without a mark: ${shown.slice(0, 160)}`).toBe(true)
  })

  it('drops a blank entry instead of costing the reader the real options', () => {
    const { container } = card({ version: '1', id: 'f3', kind: 'choice', title: 'Pilih', options: 'Keluarga||Date' })
    expect(options(container).map((row) => row.textContent?.trim())).toEqual(['Keluarga', 'Date'])
  })

  it('keeps the order the answer sent', () => {
    const { container } = card({ version: '1', id: 'f4', kind: 'choice', title: 'Pilih', options: 'Zebra|Apel|Mangga' })
    expect(options(container).map((row) => row.textContent?.trim())).toEqual(['Zebra', 'Apel', 'Mangga'])
  })

  it('leaves a number exactly as it was written', () => {
    const { container } = card({ version: '1', id: 'f5', kind: 'choice', title: 'Pilih', options: 'Rp8.299.000|Rp8.450.000' })
    const shown = container.textContent ?? ''
    expect(shown).toContain('Rp8.299.000')
    expect(shown).not.toContain('8299000')
    expect(shown).not.toContain('Rp8,3jt')
  })

  it('keeps quotes, ampersands, angle brackets and emoji as text', () => {
    const label = 'Kutip "ini" & <b>tebal</b> \u{1F35C}'
    const { container } = card({ version: '1', id: 'f6', kind: 'choice', title: 'Pilih', options: `${label}|Dua` })
    expect(container.textContent).toContain(label)
    expect(container.querySelector('b')).toBeNull()
  })

  it('shows nothing it was not given', () => {
    const { container } = card({ version: '1', id: 'f7', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    const shown = container.textContent ?? ''
    expect(shown).not.toMatch(/Pertanyaan \d+ dari \d+/)
    expect(shown).not.toMatch(/\b0\b/)
    expect(options(container).map((row) => row.textContent?.trim())).toEqual(['Satu', 'Dua'])
  })
})

describe('choice card: the geometry matches the benchmark page', () => {
  it('uses the card radius and air the benchmark draws with', () => {
    const { container } = card({ version: '1', id: 'g1', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    const style = (container.firstElementChild?.getAttribute('style') ?? '').replace(/\s+/g, '')
    // WIDGET_SHELL_CLASS: rounded-3xl, py-3 px-3.5, no border, no shadow
    expect(style).toContain('border-radius:24px')
    expect(style).toContain('padding:12px14px')
    expect(style).toContain('border:0px')
    expect(style).toContain('box-shadow:none')
  })

  it('asks the question at the body size and gives the rows no tint', () => {
    const { container } = card({ version: '1', id: 'g2', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    const at17 = [...container.querySelectorAll('[style]')].filter((node) => /font-size:\s*17px/.test(node.getAttribute('style') ?? ''))
    expect(at17.length, 'no size without a type role').toBe(0)
    const option = [...container.querySelectorAll('label[data-tone]')].find((node) => (node.textContent ?? '').trim() === 'Satu')
    const rowStyle = (option?.getAttribute('style') ?? '').replace(/\s+/g, '')
    expect(rowStyle).toContain('background:transparent')
    expect(rowStyle).toContain('border:0')
  })
})
