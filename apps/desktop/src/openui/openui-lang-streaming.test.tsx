// @vitest-environment jsdom
/**
 * A message that is nothing but an OpenUI Lang program, while it is still
 * arriving.
 *
 * The program is rebuilt from the whole message text on every token, so drawing
 * it mid-stream parses half a program again and again and paints a card that
 * grows statement by statement. The reader gets a quiet waiting mark instead —
 * never the raw program — and the card once the turn settles: the same rule a
 * fenced program inside a prose answer already follows.
 */
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

import { MarkdownTextContent } from '@/components/assistant-ui/markdown-text'
import { setUiMode } from '@/store/ui-mode'

const PROGRAM = [
  'root = Col([title, pick])',
  'title = Title("Mau kopi apa?", "lg")',
  'pick = Slider($cups, 1, 4, 1, "Gelas")'
].join('\n')

const FENCED = ['```openui', PROGRAM, '```'].join('\n')

// The same program as the model actually streams it: the state it reads comes
// first, so the message opens with a statement that is not the entry point.
const PREFIX = '$cups = 2'
const COMMENT = '// the picker below reads this'
const PREFIXED = [PREFIX, PROGRAM].join('\n')
const PREFIXED_TO_ROOT = [COMMENT, PREFIX, 'root = Col([title, pick])'].join('\n')

beforeEach(() => {
  setUiMode('visual')
})

afterEach(() => {
  cleanup()
  setUiMode('default')
})

describe('Visual mode / a program that is the whole message', () => {
  it('shows a waiting mark while it streams: no surface, and no program text', () => {
    const { container } = render(<MarkdownTextContent isRunning text={PROGRAM} />)

    expect(container.querySelector('[data-openui-lang]')).toBeNull()
    expect(container.querySelector('[data-openui-waiting]')).not.toBeNull()
    expect(container.querySelector('[role="status"]')).not.toBeNull()
    // The program itself is never shown as text: it is not what the reader asked for.
    expect(container.textContent).not.toContain('root =')
    expect(container.textContent).not.toContain('Col(')
  })

  it('draws the card once the answer settles', async () => {
    const { container } = render(<MarkdownTextContent isRunning={false} text={PROGRAM} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 20000 })
    expect(container.textContent).toContain('Mau kopi apa?')
  })
})

describe('Visual mode / a fenced program inside a prose answer', () => {
  it('stays code while it streams, exactly as it did before', () => {
    const mixed = ['Kopi susu lebih aman buat kerja malam.', '', FENCED].join('\n')
    const { container } = render(<MarkdownTextContent isRunning text={mixed} />)

    expect(container.querySelector('[data-openui-lang]')).toBeNull()
    expect(container.textContent).toContain('root = Col')
  })

  it('draws once the answer settles', async () => {
    const mixed = ['Kopi susu lebih aman buat kerja malam.', '', FENCED].join('\n')
    const { container } = render(<MarkdownTextContent isRunning={false} text={mixed} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 20000 })
  })
})

// `looksLikeProgram` needs the entry point, so everything the model writes
// before `root = Col(` is not a program yet. Shown as markdown, that prefix is
// the model's source on screen for as long as it lasts, and it turns into a card
// a token later: the flash this branch exists to remove, one statement earlier.
describe('Visual mode / a program that opens with statements before `root`', () => {
  it('waits behind the mark on a statement that comes before the entry point', () => {
    const { container } = render(<MarkdownTextContent isRunning text={PREFIX} />)

    expect(container.querySelector('[data-openui-waiting]')).not.toBeNull()
    expect(container.querySelector('[data-openui-lang]')).toBeNull()
    expect(container.textContent).not.toContain('$cups')
  })

  it('keeps waiting at every chunk boundary before `root` arrives, never showing the source', () => {
    const { container, rerender } = render(<MarkdownTextContent isRunning text={PREFIX} />)
    expect(container.querySelector('[data-openui-waiting]')).not.toBeNull()

    rerender(<MarkdownTextContent isRunning text={`${PREFIX}\n`} />)
    expect(container.querySelector('[data-openui-waiting]')).not.toBeNull()
    expect(container.textContent).not.toContain('$cups')

    rerender(<MarkdownTextContent isRunning text={`${COMMENT}\n${PREFIX}`} />)
    expect(container.querySelector('[data-openui-waiting]')).not.toBeNull()
    expect(container.textContent).not.toContain('the picker below reads this')

    rerender(<MarkdownTextContent isRunning text={PREFIXED_TO_ROOT} />)
    expect(container.querySelector('[data-openui-waiting]')).not.toBeNull()
    expect(container.querySelector('[data-openui-lang]')).toBeNull()
  })

  it('draws the card only once the whole program has settled', async () => {
    const { container, rerender } = render(<MarkdownTextContent isRunning text={PREFIXED_TO_ROOT} />)
    expect(container.querySelector('[data-openui-waiting]')).not.toBeNull()

    rerender(<MarkdownTextContent isRunning={false} text={PREFIXED} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 20000 })
  })

  it('leaves an answer that starts with an ordinary word as prose', () => {
    const prose = 'Kopi susu lebih aman buat kerja malam.'
    const { container } = render(<MarkdownTextContent isRunning text={prose} />)

    expect(container.querySelector('[data-openui-waiting]')).toBeNull()
    expect(container.textContent).toContain('Kopi susu')
  })
})
