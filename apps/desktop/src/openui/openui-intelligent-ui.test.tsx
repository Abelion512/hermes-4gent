// @vitest-environment jsdom
/**
 * Intelligent UI in the transcript, end to end inside the message renderer:
 *
 *  1. Visual mode draws a model program with the published Intelligent UI
 *     library, in the same markdown part every assistant answer goes through;
 *  2. Default mode is plain text and never loads the renderer;
 *  3. the Appearance choice persists, and switching modes back and forth keeps
 *     the transcript readable;
 *  4. the library is the published one, not a hand-written set of components.
 */
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { MarkdownTextContent } from '@/components/assistant-ui/markdown-text'
import { openUiLangEmissionDraft } from '@/openui/lang-emission'
import { $uiMode, setUiMode } from '@/store/ui-mode'

const PROGRAM = `$cups = 2
root = Col([title, note, picker])
title = Title("Kopi susu atau americano?", "lg")
note = Markdown("Buat kerja malam, gula aren bikin ngantuk lebih cepat.")
picker = Slider($cups, 1, 4, 1, "Gelas")`

const STORAGE_KEY = 'hermes.desktop.ui-mode.v1'

beforeEach(() => {
  window.localStorage.clear()
  window.history.replaceState({}, '', '/')
  $uiMode.set('default')
})

afterEach(() => {
  cleanup()
  vi.resetModules()
})

/** The store reads localStorage once, at import time: reload it like a fresh page. */
async function reloadMode(value: 'default' | 'visual') {
  window.localStorage.setItem(STORAGE_KEY, value)
  vi.resetModules()
  const mod = await import('@/store/ui-mode')

  return mod
}

describe('Intelligent UI in the transcript', () => {
  it('draws the program with the published library and keeps the prose readable', async () => {
    setUiMode('visual')

    const { container } = render(<MarkdownTextContent isRunning={false} text={PROGRAM} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 8000 })

    const text = container.textContent ?? ''

    expect(text).toContain('Kopi susu atau americano?')
    expect(text).toContain('gula aren bikin ngantuk lebih cepat')
    // The source is not shown: the program became the interface.
    expect(text).not.toContain('root = Col')
  })

  it('shows a program message as text in default mode and never loads the renderer', async () => {
    setUiMode('default')

    const { container } = render(<MarkdownTextContent isRunning={false} text={PROGRAM} />)

    // The renderer stays out of the graph, and the answer is still readable: default
    // shows the program's own text instead of an empty message (PR #41).
    expect(container.querySelector('[data-openui-lang]')).toBeNull()
    expect(container.textContent ?? '').toContain('root =')
    expect(container.textContent ?? '').toContain('Col(')
  })

  it('keeps the prose and shows a fenced program as text in default mode', async () => {
    setUiMode('default')

    const fenced = `Kopi susu lebih aman buat kerja malam.\n\n\`\`\`openui\n${PROGRAM}\n\`\`\``
    const { container } = render(<MarkdownTextContent isRunning={false} text={fenced} />)
    const text = container.textContent ?? ''

    expect(text).toContain('Kopi susu lebih aman buat kerja malam.')
    // The fence is not drawn as an interface here, but its program is not thrown away
    // either: the reader still sees the words (PR #41).
    expect(text).toContain('root =')
    expect(text).toContain('Col(')
    expect(container.querySelector('[data-openui-lang]')).toBeNull()
  })

  it('leaves a prose-only answer unchanged in both modes', async () => {
    const prose = 'Ini jawaban biasa tanpa antarmuka.'
    const first = render(<MarkdownTextContent isRunning={false} text={prose} />)

    expect(first.container.textContent ?? '').toContain(prose)

    setUiMode('visual')
    first.rerender(<MarkdownTextContent isRunning={false} text={prose} />)

    expect(first.container.textContent ?? '').toContain(prose)
    expect(first.container.querySelector('[data-openui-lang]')).toBeNull()
  })

  it('keeps the Appearance choice after a reload', async () => {
    const first = await reloadMode('default')

    expect(first.$uiMode.get()).toBe('default')
    first.setUiMode('visual')
    expect(window.localStorage.getItem(STORAGE_KEY)).toBe('visual')

    const second = await reloadMode('visual')

    expect(second.$uiMode.get()).toBe('visual')
  })

  it('switches modes back and forth without losing the transcript', async () => {
    setUiMode('default')
    const { container, rerender } = render(<MarkdownTextContent isRunning={false} text={PROGRAM} />)

    // Default shows the program as text: a message never arrives empty in the lane it
    // was not written for (PR #41).
    expect(container.textContent ?? '').toContain('root = Col')

    setUiMode('visual')
    rerender(<MarkdownTextContent isRunning={false} text={PROGRAM} />)
    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 8000 })

    setUiMode('default')
    rerender(<MarkdownTextContent isRunning={false} text={PROGRAM} />)

    // Back in Default the program is shown as text again, not hidden.
    expect(container.textContent ?? '').toContain('root = Col')
  })

  it('is the published library, not a hand-written component set', async () => {
    const { langLibrary } = await import('@/openui/lang-library')
    const names = Object.keys(langLibrary.components)

    expect(names.length).toBeGreaterThanOrEqual(50)
    expect(names).toEqual(expect.arrayContaining(['Col', 'Row', 'Card', 'Table', 'Slider', 'Chart', 'Markdown']))
    // The slice-1 shapes are gone: the model composes from primitives instead.
    expect(names).not.toEqual(expect.arrayContaining(['Stack', 'ChoiceCards', 'KpiTiles', 'DayTabs']))
    expect(Object.keys(langLibrary.functions ?? {}).length).toBeGreaterThanOrEqual(50)
  })

  it('tells the model to write a program only in visual mode', async () => {
    const draft = { text: 'bandingin bun sama pnpm' }

    setUiMode('default')
    const plain = openUiLangEmissionDraft(draft as never).text

    // Default carries the suppression note instead of the program prompt (PR #41).
    expect(plain.startsWith('bandingin bun sama pnpm')).toBe(true)
    expect(plain).toContain('Do not answer with an openui-lang program')
    expect(plain).not.toContain('@Format')

    setUiMode('visual')
    const visual = openUiLangEmissionDraft(draft as never).text

    expect(visual).toContain('openui-lang')
    expect(visual).toContain('@Format')
  })

  it('overrides the platform HTML widget recipe in visual mode only', async () => {
    const { OPENUI_LANG_EMISSION_NOTE } = await import('@/openui/lang-emission')

    expect(OPENUI_LANG_EMISSION_NOTE).toContain('openui-lang')
    expect(OPENUI_LANG_EMISSION_NOTE).toContain('::preview')
    expect(OPENUI_LANG_EMISSION_NOTE).toContain('Do not write an HTML file')

    setUiMode('default')
    // In default mode the draft keeps the user's words and adds the plain-text
    // instruction instead of the Lang note, so the answer cannot arrive as a
    // program the default renderer cannot draw.
    const plain = openUiLangEmissionDraft({ text: 'bikin chart penjualan' } as never).text

    expect(plain.startsWith('bikin chart penjualan')).toBe(true)
    expect(plain).toContain('Do not answer with an openui-lang program')
    expect(plain).not.toContain('::preview')
  })


  it('draws a prose-only answer with no container of ours', async () => {
    setUiMode('visual')

    const { container } = render(
      <MarkdownTextContent isRunning={false} text="Iya, kopi susu gula aren lebih aman buat kerja malam." />
    )

    expect(container.querySelector('[data-openui-lang]')).toBeNull()
    expect(container.querySelector('[data-openui-scope]')).toBeNull()
    expect(container.textContent ?? '').toContain('kopi susu gula aren')
  })

  it('keeps prose and components in one part, with no frame of ours', async () => {
    setUiMode('visual')

    const { container } = render(<MarkdownTextContent isRunning={false} text={PROGRAM} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 8000 })

    const ready = container.querySelector('[data-openui-lang="ready"]') as HTMLElement

    // No card class of ours around the answer; the model's own primitives are the boxes.
    expect(ready.className).not.toMatch(/border|card|panel|frame|shadow/i)
    expect(ready.textContent ?? '').toContain('Kopi susu atau americano?')
    expect(ready.querySelector('input[type="range"], [role="slider"]')).not.toBeNull()
  })


  it('renders native markdown and tables untouched in native mode', async () => {
    setUiMode('default')

    const markdown = [
      'Ringkasan biaya:',
      '',
      '| Pos | Jumlah |',
      '| --- | --- |',
      '| Sewa | 2.500.000 |',
      '| Makan | 1.200.000 |'
    ].join('\n')
    const { container } = render(<MarkdownTextContent isRunning={false} text={markdown} />)

    await waitFor(() => expect(container.querySelector('table')).not.toBeNull(), { timeout: 4000 })

    const text = container.textContent ?? ''

    expect(text).toContain('Ringkasan biaya:')
    expect(text).toContain('Sewa')
    expect(text).toContain('1.200.000')
    // No OpenUI wrapper, theme scope or program remnant on the native path.
    expect(container.querySelector('[data-openui-lang]')).toBeNull()
    expect(container.querySelector('[data-openui-scope]')).toBeNull()
    expect(text).not.toContain('root =')
  })

  it('draws the reference photo and line-break programs as they are written', async () => {
    setUiMode('visual')

    const reference = [
      'root = Col([title, photos, md])',
      'title = Title("A slow Saturday in Lisbon", "lg")',
      'photos = Grid([SearchImage("Belem Tower Lisbon"), SearchImage("Alfama Lisbon")], 3, 100, 2)',
      'md = Markdown("- Trams 28 and 12 get crowded after 10 AM.\\n- Wear shoes with grip.")'
    ].join('\n')
    const { container } = render(<MarkdownTextContent isRunning={false} text={reference} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 8000 })

    // The app's own SearchImage has to be on the transcript path too: the renderer
    // drops a component it does not know without reporting an error, which is an
    // empty grid in the answer and nothing to read in the log.
    await waitFor(() => expect(container.querySelectorAll('.iui-image').length).toBe(2), { timeout: 4000 })

    // `\n` inside a program string is a line break, not two visible letters.
    expect(container.querySelectorAll('li').length).toBe(2)
    expect(container.textContent ?? '').not.toContain('\\n')
  })

  it('draws the reference timeline program with its connector and time markers', async () => {
    setUiMode('visual')

    // Copied verbatim from the reference app's gallery (thesysdev/open-intelligent-ui,
    // src/app/gallery/programs.ts, the "lists" entry): the timeline surface is a List
    // whose markers are joined by a line, each item marked with the time it happens.
    const timeline = [
      'root = Card([Title("Sunday cooking schedule", "lg"), Text("Assuming you serve at **2:00 PM**.", "sm", "muted"), schedule, Divider(), Grid([packing, steps], 2, 240, 6)])',
      'schedule = List([a, b, c, d], "none", true)',
      'a = ListItem("Prepare everything", "Season the lamb, peel the potatoes and trim the beans.", "10:45 AM")',
      'b = ListItem("Start roasting", "The lamb goes into a 200\u00b0C oven until it reaches 60\u00b0C inside.", "11:15 AM")',
      'c = ListItem("Potatoes in", "Parboil for 10 minutes, rough up the edges and roast in hot oil.", "12:00 PM")',
      'd = ListItem("Rest and carve", "Rest the lamb for 20 minutes while the gravy simmers.", "1:30 PM")',
      'packing = Col([Title("Packing", "sm"), List(["Light rain jacket", "Comfortable shoes", "A reusable bottle"])], 2)',
      'steps = Col([Title("Steps", "sm"), List(["Choose a direction", "Explore the answer", "Keep the conversation going"], "number")], 2)'
    ].join('\n')

    const { container } = render(<MarkdownTextContent isRunning={false} text={timeline} />)

    await waitFor(() => expect(container.querySelector('[data-openui-lang="ready"]')).not.toBeNull(), { timeout: 8000 })

    const rail = container.querySelector('.openui-intelligent-list--timeline')

    expect(rail).not.toBeNull()

    // The four times are the items' own markers, in the order the program wrote them,
    // and the List is the one the package draws (not a component of ours).
    const markers = Array.from(rail!.querySelectorAll('.openui-intelligent-list-marker')).map(node =>
      (node.textContent ?? '').trim()
    )

    expect(markers).toEqual(['10:45 AM', '11:15 AM', '12:00 PM', '1:30 PM'])
    expect(rail!.querySelectorAll('.openui-intelligent-list-row').length).toBe(4)

    // The numbered steps beside the schedule keep their own marker kind.
    expect(container.querySelectorAll('.openui-intelligent-list--marker-number').length).toBe(1)

    // The program is the answer: its source never shows.
    expect(container.textContent ?? '').not.toContain('root =')
  })

  it('the library has no route to the composer', () => {
    const source = readFileSync(join(process.cwd(), 'src/openui/lang-library.tsx'), 'utf8')

    expect(source).not.toMatch(/composer|use-prompt-actions|session-store|submit/i)
  })
})
