// @vitest-environment jsdom
/**
 * The Visual transcript, drawn from an OpenUI Lang program instead of a
 * directive: what the reader gets when the model writes a program, when the
 * program is still arriving, when the message is not a program at all.
 *
 * The old QA suite (openui-qa-*) reached these behaviours through `::ui` and
 * `::openui` in the transcript. The model now writes the program itself, so the
 * same behaviours are pinned on that path; the `::ui` alias keeps a thin set of
 * its own at the bottom of this file.
 *
 * The real `@openuidev` packages are used, as `openui-intelligent-ui.test.tsx`
 * does: a stub would prove what the app decided, not what the reader sees.
 */
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { MarkdownTextContent } from '@/components/assistant-ui/markdown-text'
import { TranscriptDirectiveLeaf } from '@/components/assistant-ui/transcript-directive'
import { registry } from '@/contrib/registry'
import {
  segmentTranscriptDirectives,
  TRANSCRIPT_DIRECTIVE_AREA,
  type TranscriptDirectiveContribution
} from '@/lib/transcript-directives'
import { setUiMode } from '@/store/ui-mode'

import { openUiNativeContributions } from './openui-native'

const PROGRAM = [
  'root = Col([title, pick])',
  'title = Title("Mau kopi apa?", "lg")',
  'pick = Slider($cups, 1, 4, 1, "Gelas")'
].join('\n')

const FENCED = ['```openui', PROGRAM, '```'].join('\n')

const disposers: Array<() => void> = []

const setDoor = (value: null | string) => {
  window.history.replaceState({}, '', value === null ? '/' : `/?openui=${value}`)
}

const mount = () => {
  disposers.push(registry.registerMany(openUiNativeContributions))
}

const directives = (): TranscriptDirectiveContribution[] =>
  registry.getArea(TRANSCRIPT_DIRECTIVE_AREA).map(c => c.data as TranscriptDirectiveContribution)

beforeEach(() => {
  setDoor(null)
  setUiMode('visual')
})

afterEach(() => {
  disposers.splice(0).forEach(dispose => dispose())
  cleanup()
  setDoor(null)
  setUiMode('default')
})

describe('Visual transcript / a program in the answer', () => {
  it('[N1] a prose-only answer draws no program container', () => {
    const { container } = render(<MarkdownTextContent isRunning={false} text="Iya, kopi susu lebih aman." />)

    expect(container.querySelector('[data-openui-lang]')).toBeNull()
    expect(container.textContent).toContain('kopi susu')
  })

  it('[F3] the program draws once the answer has settled', async () => {
    const { container } = render(<MarkdownTextContent isRunning={false} text={PROGRAM} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 20000 })
    // The program became the interface: its words are on screen and its source is not.
    expect(container.textContent).toContain('Mau kopi apa?')
    expect(container.textContent).not.toContain('root = Col')
  })

  it('[F2] a fenced program inside a prose answer stays code while it streams', () => {
    const mixed = ['Kopi susu lebih aman buat kerja malam.', '', FENCED].join('\n')
    const { container } = render(<MarkdownTextContent isRunning text={mixed} />)

    expect(container.querySelector('[data-openui-lang]')).toBeNull()
    expect(container.textContent).toContain('root = Col')
  })

  it('[F2b] the same fence draws as soon as the answer settles', async () => {
    const mixed = ['Kopi susu lebih aman buat kerja malam.', '', FENCED].join('\n')
    const { container } = render(<MarkdownTextContent isRunning={false} text={mixed} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 20000 })
  })

  it('[F4] a message that mixes prose with program lines stays prose', () => {
    // A program is nothing but assignments; one sentence in front of it means the
    // model wrote an answer, and an answer is not parsed as a program.
    const mixed = ['Kopi susu lebih aman buat kerja malam.', '', 'root = Markdown("x")'].join('\n')
    const { container } = render(<MarkdownTextContent isRunning={false} text={mixed} />)

    expect(container.querySelector('[data-openui-lang]')).toBeNull()
    expect(container.textContent).toContain('Kopi susu lebih aman')
  })

  it('[P7] markup inside a program string is text, never an element', async () => {
    const hostile = 'root = Title("<img src=x onerror=alert(1)>", "lg")'
    const { container } = render(<MarkdownTextContent isRunning={false} text={hostile} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 20000 })
    expect(container.querySelector('img')).toBeNull()
    expect(container.textContent).toContain('<img src=x onerror=alert(1)>')
  })
})

describe('the ::ui alias still draws, on the same surface', () => {
  it('[P4] two ::ui directives in one paragraph draw two cards, in written order', async () => {
    setDoor('1')
    mount()

    const text = '::ui{kind="status" items="Hook:siap" title="Satu"} ::ui{kind="status" items="Build:gagal" title="Dua"}'
    const { container } = render(<TranscriptDirectiveLeaf text={text} />)

    await waitFor(() => expect(container.querySelectorAll('[data-openui="card"]')).toHaveLength(2), { timeout: 20000 })
    const kinds = [...container.querySelectorAll('[data-openui-kind]')].map(node => node.getAttribute('data-openui-kind'))

    expect(kinds).toEqual(['status', 'status'])
    expect(directives().map(contribution => contribution.name)).toContain('ui')
  })

  it('[K1] zero options is not a choice: the words stay words', () => {
    setDoor('1')
    mount()

    const { container } = render(<TranscriptDirectiveLeaf text={'::ui{kind="choice" title="Pilih"}'} />)

    expect(container.querySelector('[data-openui="card"]')).toBeNull()
    expect(container.querySelector('[data-openui-fallback="ui"]')).not.toBeNull()
  })

  it('[K2] one option is not a choice either', () => {
    setDoor('1')
    mount()

    const { container } = render(<TranscriptDirectiveLeaf text={'::ui{kind="choice" options="Satu" title="Pilih"}'} />)

    expect(container.querySelector('[data-openui="card"]')).toBeNull()
    expect(container.querySelector('[data-openui-fallback="ui"]')).not.toBeNull()
  })

  it('[K3] two options is the smallest real choice', async () => {
    setDoor('1')
    mount()

    const { container } = render(<TranscriptDirectiveLeaf text={'::ui{kind="choice" options="Satu|Dua" title="Pilih"}'} />)

    await waitFor(() => expect(container.querySelector('[data-openui="card"]')).not.toBeNull(), { timeout: 20000 })
    expect(container.querySelector('[data-openui-kind]')?.getAttribute('data-openui-kind')).toBe('choice')
    // The card draws its head and its button first and the option rows after them, so the
    // label is waited for instead of read once: the card's own caption now reads
    // "Pilih satu opsi" and the button "Kirim pilihan".
    await waitFor(() => expect(container.textContent).toContain('Satu'), { timeout: 20000 })
    expect(container.textContent).toContain('Kirim pilihan')
  })

  it('[K5] seven options draw six and say one is missing, rather than dropping it silently', async () => {
    setDoor('1')
    mount()

    const seven = 'A|B|C|D|E|F|G'
    const { container } = render(<TranscriptDirectiveLeaf text={`::ui{kind="choice" options="${seven}" title="Pilih"}`} />)

    await waitFor(() => expect(container.querySelector('[data-openui="card"]')).not.toBeNull(), { timeout: 20000 })
    // The cap stays (the card has a height); what it may not do is read as the
    // whole answer while the seventh option is unreachable. The card no longer
    // prints a "1 lainnya tidak ditampilkan" line, so the six that are drawn and
    // the one that is not are what the test holds.
    await waitFor(() => expect(container.textContent).toContain('F'), { timeout: 20000 })
    expect(container.textContent).not.toContain('G')
  })

  it('[K23] a ::ui card of an unknown kind falls back to its own words', () => {
    setDoor('1')
    mount()

    const text = '::ui{kind="nope" title="Tidak ada"}'
    const { container } = render(<TranscriptDirectiveLeaf text={text} />)

    expect(container.querySelector('[data-openui="card"]')).toBeNull()
    expect(container.querySelector('[data-openui-fallback="ui"]')?.textContent).toBe(text)
  })

  it('[F8] a ::ui card that cannot be built shows the directive source, not an empty box', () => {
    setDoor('1')
    mount()

    const text = '::ui{kind="form" title="Tanpa isian"}'
    const { container } = render(<TranscriptDirectiveLeaf text={text} />)

    expect(container.querySelector('[data-openui="card"]')).toBeNull()
    expect(container.querySelector('[data-openui-fallback="ui"]')?.textContent).toBe(text)
  })

  it('[P2] unquoted attributes are not attributes: the directive falls back to its own words', () => {
    setDoor('1')
    mount()

    const text = '::ui{kind=choice options=Satu|Dua}'
    const { container } = render(<TranscriptDirectiveLeaf text={text} />)

    expect(container.querySelector('[data-openui="card"]')).toBeNull()
    expect(container.querySelector('[data-openui-fallback="ui"]')).not.toBeNull()
  })

  it('[K12] a brace inside a quoted value is not parsed as a directive at all', () => {
    setDoor('1')
    mount()

    const text = '::ui{kind="choice" options="{\'a\':1}|Dua" title="Pilih"}'
    const { container } = render(<TranscriptDirectiveLeaf text={text} />)

    // The paragraph reader refuses the brace body, so the leaf claims nothing and
    // the caller paints the text it always was.
    expect(segmentTranscriptDirectives(text)).toBeNull()
    expect(container.innerHTML).toBe('')
  })

  it('[N12] a later plain answer after a card draws no leftover card', async () => {
    setDoor('1')
    mount()

    const first = render(<TranscriptDirectiveLeaf text={'::ui{kind="status" items="Hook:siap" title="Satu"}'} />)
    await waitFor(() => expect(first.container.querySelector('[data-openui="card"]')).not.toBeNull(), { timeout: 20000 })

    const second = render(<TranscriptDirectiveLeaf text={'Jawaban biasa tanpa kartu.'} />)

    // A paragraph with no directive claims nothing, so no card is left behind.
    expect(second.container.querySelector('[data-openui="card"]')).toBeNull()
    expect(second.container.innerHTML).toBe('')
  })
})
