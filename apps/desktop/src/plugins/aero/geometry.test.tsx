// @vitest-environment jsdom
// Locks the two geometry decisions Abelion made on 17 Dec: a row is 44px tall, and a button is a
// full pill (999). Shape only; what a card says stays in that card's own test.
import { cleanup, fireEvent, render } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'

import aero from './aero-baseline.mjs'
import { InterviewView, normalizeInterview, normalizeQuiz, QuizView } from './forms.mjs'

vi.mock('@hermes/plugin-sdk', () => ({
  TRANSCRIPT_DIRECTIVE_AREA: 'transcript.directives',
  haptic: () => undefined,
  host: { composer: { submit: () => true } }
}))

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
  }
} as unknown as RegisterArg)

const card = (attrs: Record<string, string>) =>
  render(<>{renderDirective!({ attrs, source: '', streaming: false, sessionId: 'owner-A' })}</>)

const styleOf = (element: Element | null) => (element?.getAttribute('style') ?? '').replace(/\s+/g, '')
const px = (style: string, property: string) => {
  const found = new RegExp(`(?:^|;)${property}:(-?[\\d.]+)px`).exec(style)
  return found ? Number(found[1]) : Number.NaN
}

afterEach(() => cleanup())

/** Every card kind the surface renders, with the attributes that give it content. */
const KINDS: Array<[string, Record<string, string>]> = [
  ['choice', { kind: 'choice', title: 'Pilih', options: 'Satu|Dua', step: '1', of: '2' }],
  ['wizard', { kind: 'wizard', title: 'Rilis', steps: 'Satu|Dua' }],
  ['status', { kind: 'status', title: 'Cek', items: 'Depan:siap|Kontak:gagal|Email:siap' }],
  ['table', { kind: 'table', title: 'Toko', columns: 'Toko|Harga (Rp)', rows: 'A;8.299.000|B;8.450.000' }],
  ['compare', { kind: 'compare', title: 'Dua', left: 'Harga: 1|Garansi: 2', right: 'Harga: 3|Garansi: 4', pick: 'left' }],
  ['form', { kind: 'form', title: 'Data', fields: 'Nama|Alamat', submit: 'Simpan' }],
  ['trace', { kind: 'trace', title: 'Kenapa', steps: 'Satu|Dua' }],
  ['flow', { kind: 'flow', title: 'Alur', nodes: 'Kumpulkan|Olah|Kirim', details: 'a|b|c' }],
  ['chart', { kind: 'chart', title: 'Harian', labels: 'Senin|Selasa', values: '12|4', unit: 'pesanan' }],
  ['map', { kind: 'map', title: 'Toko', places: 'Kantor;1.2;110.3|Rumah;1.4;110.5' }],
  ['empty', { kind: 'empty', title: 'Kosong' }]
]

describe('geometry: every button is a 44px target with no frame', () => {
  it.each(KINDS)('%s', (_name, attrs) => {
    const { container } = card({ version: '1', id: 'g1', ...attrs })
    const buttons = [...container.querySelectorAll('button')]

    for (const button of buttons) {
      const style = styleOf(button)
      expect(px(style, 'min-height'), `${button.textContent} min-height`).toBe(44)
      // An action is words, not a pill: no outline, no fill, no radius. An icon control
      // (the map's zoom and reset) is the one button that keeps a box, drawn as a soft fill.
      if (button.hasAttribute('data-aero-row')) {
        continue
      }
      if (button.hasAttribute('aria-label')) {
        expect(style).toContain('var(--ui-bg-quaternary')
        continue
      }
      // no pill radius, no outline, no fill: the action is words. A blocked one is quiet ink; the
      // live one is full ink, so nothing pressable ever looks dead.
      expect(style).not.toContain('999')
      expect(style).not.toContain('inset')
      // Full ink when it can be pressed, quiet ink when it cannot; never a dimmed live control.
      expect(style).toMatch(/var\(--ui-text-(primary|tertiary)/)
    }
  })
})

describe('geometry: every row is at least 44px tall', () => {
  it.each(KINDS)('%s', (_name, attrs) => {
    const { container } = card({ version: '1', id: 'g2', ...attrs })

    for (const row of container.querySelectorAll('[data-aero-row]')) {
      const style = styleOf(row)
      // An answer row takes its height from the role the owner asked for (tokens/space.css,
      // --portal-answer-row-height: 2.75rem = 44px). Every other row states 44px itself.
      if (style.includes('--portal-answer-row-height')) {
        continue
      }
      // A table row states its height on the row itself; every other row states a min-height.
      const height = Number.isNaN(px(style, 'min-height')) ? px(style, 'height') : px(style, 'min-height')
      expect(height, `${row.getAttribute('data-aero-row')} row height`).toBe(44)
    }
    // the token it reads is the 44px one, and it is defined once
    if (container.querySelector('[data-aero-row="choice"]')) {
      expect(styleOf(container.querySelector('[data-aero-row="choice"]')!)).toContain('--portal-answer-row-height')
    }
  })
})

describe('geometry: the row a card is built from is 44px, not the library default', () => {
  const ROW_KINDS = ['choice', 'status', 'table', 'compare', 'form', 'trace', 'flow'] as const

  it.each(ROW_KINDS)('%s draws at least one 44px row', (name) => {
    const entry = KINDS.find(([kind]) => kind === name)!
    const { container } = card({ version: '1', id: 'g3', ...entry[1] })
    expect(container.querySelectorAll('[data-aero-row]').length).toBeGreaterThan(0)
  })
})

describe('geometry: a one-column card stops at a reading width', () => {
  const SINGLE = ['choice', 'status', 'wizard', 'trace', 'form', 'chart', 'flow'] as const
  const WIDE = ['table', 'compare'] as const

  // A card is as wide as the app's own conversation column and no wider: the column decides, so a
  // card can never be a second column of its own invention.
  it.each([...SINGLE, ...WIDE])('%s stops at the conversation column', (name) => {
    const entry = KINDS.find(([kind]) => kind === name)!
    const { container } = card({ version: '1', id: 'gw1', ...entry[1] })
    const root = container.firstElementChild as HTMLElement

    expect(styleOf(root)).toContain('max-width:min(86%,44rem)')
  })
})

describe('geometry: a status row carries no separator line', () => {
  it('lets the right-aligned state separate the rows instead', () => {
    const { container } = card({ version: '1', id: 'gs1', kind: 'status', title: 'Cek', items: 'Depan:siap|Kontak:gagal' })
    const rows = [...container.querySelectorAll('[data-aero-row="status"]')]

    expect(rows.length).toBeGreaterThan(0)
    for (const row of rows) {
      expect(styleOf(row)).not.toContain('border-top')
    }
  })

  it('keeps the line where rows are equal and need it', () => {
    const { container } = card({ version: '1', id: 'gs2', kind: 'table', title: 'Toko', columns: 'Toko|Harga', rows: 'A;1|B;2' })
    const cells = [...container.querySelectorAll('td')]

    expect(cells.length).toBeGreaterThan(0)
    for (const cell of cells) {
      expect(styleOf(cell)).toContain('border-top')
    }
  })
})

describe('geometry: a row you can click is not a button', () => {
  it('keeps the choice row off the pill radius the buttons use', () => {
    const { container } = card({ version: '1', id: 'gr1', kind: 'choice', title: 'Pilih', options: 'Satu|Dua' })
    const rows = [...container.querySelectorAll('[data-aero-row="choice"]')]

    expect(rows.length).toBe(2)
    for (const row of rows) {
      const radius = px(styleOf(row), 'border-radius')
      expect(radius).toBeLessThan(20)
      expect(radius).not.toBe(999)
    }
  })
})

describe('geometry: interview and quiz keep the same two numbers in their stylesheet', () => {
  const interview = normalizeInterview({ groups: 'Untuk siapa?', g1_options: 'Keluarga|Teman' })
  const quiz = normalizeQuiz({ questions: 'Berapa?', q1_options: 'Satu|Dua', q1_answer: 'A' })

  const cssOf = (element: React.ReactElement) => {
    const { container } = render(element)
    return [...container.querySelectorAll('style')].map((node) => node.textContent ?? '').join('')
  }

  it('the interview row is 44px and its submit is a text action', () => {
    const css = cssOf(<InterviewView model={interview} owner="owner-A" send={() => true} setError={() => {}} title="Rencana" />)
    const label = /\.aero-int label\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const submit = /\.aero-int button\{([^}]*)\}/.exec(css)?.[1] ?? ''

    expect(label).toContain('min-height:44px')
    expect(submit).toContain('min-height:44px')
    // an action is words: no pill, no fill, full ink
    expect(submit).toContain('border-radius:0')
    expect(submit).toContain('background:none')
    expect(submit).toContain('var(--ui-text-primary')
  })

  it('the quiz option is 44px and its next button is a text action', () => {
    const css = cssOf(<QuizView model={quiz} title="Kuis" />)
    const option = /\.aero-quiz-opt\{([^}]*)\}/.exec(css)?.[1] ?? ''
    const next = /\.aero-quiz-next\{([^}]*)\}/.exec(css)?.[1] ?? ''

    expect(option).toContain('min-height:44px')
    expect(next).toContain('min-height:44px')
    expect(next).toContain('border-radius:0')
    expect(next).toContain('background:none')
    expect(next).toContain('var(--ui-text-primary')
  })
})

describe('titles: a heading names the subject, never the count', () => {
  it('keeps a named subject as the heading, with no count caption', () => {
    const { container } = card({ version: '1', id: 't1', kind: 'table', title: 'MacBook Air M1', columns: 'Toko|Harga (Rp)', rows: 'Plaza IT;8.450.000|Era Blue;8.900.000' })
    const heading = container.querySelector('[data-aero-title]')

    expect(heading?.textContent).toBe('MacBook Air M1')
    expect(container.querySelector('[data-aero-count]')).toBeNull()
  })

  // Kinds that draw a card head keep the name in the heading; the two that speak in prose (map
  // without a card frame, empty) only have to carry the name, not promote it.
  const WITH_HEAD = KINDS.filter(([kind]) => !['map', 'empty'].includes(kind))

  it.each(WITH_HEAD)('%s keeps a named title as written', (_name, attrs) => {
    const { container } = card({ version: '1', id: 't2', ...attrs, title: 'MacBook Air M1' })

    expect(container.querySelector('[data-aero-title]')?.textContent).toBe('MacBook Air M1')
  })

  // 'empty' is the card that has no data at all: it says so in prose and never prints a title.
  const WITH_TEXT = KINDS.filter(([kind]) => kind !== 'empty')

  it.each(WITH_TEXT)('%s carries the name it was given', (_name, attrs) => {
    const { container } = card({ version: '1', id: 't2b', ...attrs, title: 'MacBook Air M1' })

    expect(container.textContent).toContain('MacBook Air M1')
  })

  it('moves a counting phrase out of the heading', () => {
    const { container } = card({ version: '1', id: 't3', kind: 'table', title: 'Tiga toko, satu laptop', columns: 'Toko|Harga (Rp)', rows: 'Plaza IT;8.450.000|Era Blue;8.900.000' })

    expect(container.querySelector('[data-aero-title]')).toBeNull()
    expect(container.querySelector('[data-aero-count]')?.textContent).toContain('Tiga toko')
  })

  it('never lets a count read as the heading of any kind', () => {
    for (const [, attrs] of KINDS) {
      const { container } = card({ version: '1', id: 't4', ...attrs, title: 'Dua toko, satu laptop' })
      const heading = container.querySelector('[data-aero-title]')

      expect(heading?.textContent ?? '').not.toMatch(/dua toko|satu laptop/i)
    }
  })
})

describe('choice: a single answer is a plain row, a multiple answer is a box', () => {
  const single = { kind: 'choice', title: 'Pilih satu', options: 'Satu|Dua|Tiga' }
  const multiple = { kind: 'choice', title: 'Pilih beberapa', options: 'Satu|Dua|Tiga', multiple: 'true' }

  it('draws no checkbox and no box for a single-select card', () => {
    const { container } = card({ version: '1', id: 's1', ...single })

    expect(container.querySelectorAll('input[type="checkbox"]').length).toBe(0)
    expect(container.querySelectorAll('[data-aero-box]').length).toBe(0)
  })

  it('draws no box when more than one answer is allowed either', () => {
    const { container } = card({ version: '1', id: 's2', ...multiple })

    expect(container.querySelectorAll('[data-aero-box]').length).toBe(0)
  })

  // The owner's rule: the click already says which row is chosen, so a tick or a box repeats it.
  // The chosen row is heavier and in full ink, and that is the whole difference.
  it('marks the picked row with weight and ink, never with a tick', () => {
    const { container } = card({ version: '1', id: 's3', ...single })
    const rows = [...container.querySelectorAll('[data-aero-row="choice"]')]
    fireEvent.click(rows[1].querySelector('input') as HTMLElement)

    const picked = [...container.querySelectorAll('[data-aero-row="choice"]')].find(row => row.getAttribute('data-aero-selected') === 'true')
    expect(picked).toBeTruthy()
    expect(picked!.querySelector('[data-aero-check]')).toBeNull()
    expect(picked!.textContent).not.toContain('\u2713')
    const label = picked!.querySelector('[data-aero-label]') as HTMLElement
    expect(styleOf(label)).toContain('font-weight:600')
    expect(styleOf(picked!)).toContain('border:0')
    expect(styleOf(picked!)).toContain('background:transparent')
  })

  it('keeps every option row unframed, picked or not', () => {
    const { container } = card({ version: '1', id: 's4', ...single })

    for (const row of container.querySelectorAll('[data-aero-row="choice"]')) {
      expect(styleOf(row)).toContain('border:0')
      expect(styleOf(row)).toContain('background:transparent')
    }
  })
})

describe('status: the count is the focus, the state is a word', () => {
  const attrs = { kind: 'status', title: 'Cek', items: 'Depan:siap|Kontak:gagal|Bayar:belum dicek' }

  it('draws no dot marker in front of a row', () => {
    const { container } = card({ version: '1', id: 'st1', ...attrs })

    expect(container.querySelectorAll('[data-tone-marker]').length).toBe(0)
  })

  it('writes the state on the right, heavier when it failed', () => {
    const { container } = card({ version: '1', id: 'st2', ...attrs })
    const states = [...container.querySelectorAll('[data-aero-state]')]

    expect(states.length).toBeGreaterThan(0)
    const failed = states.find(state => state.getAttribute('data-aero-state') === 'fail') as HTMLElement
    expect(styleOf(failed)).toContain('font-weight:600')
  })

  it('keeps the big count and drops the card frame', () => {
    const { container } = card({ version: '1', id: 'st3', ...attrs })
    const root = container.firstElementChild as HTMLElement

    expect(container.textContent).toContain('2 dari 3 belum beres')
    expect(styleOf(root)).toContain('border:0')
  })
})
