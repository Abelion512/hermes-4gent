// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

import { OpenUiChatSurface } from './openui-chat-surface'

/**
 * A statement the library refuses costs its own line, not the whole card.
 *
 * The library reports a program it cannot draw through `onError`. Until this
 * patch any report replaced the card with the source prose, so one bad line in
 * the middle of a three-line program lost the other two as well. The card now
 * drops one statement per round and draws what is left; only a card with
 * nothing left to draw falls back to the prose.
 */
const rounds = vi.hoisted(() => ({ errors: 0, responses: [] as string[] }))

vi.mock('@openuidev/react-lang', async () => {
  const { createElement, useEffect } = await import('react')

  return {
    // The stub draws the program it was handed and refuses it once, the way the
    // library reports a statement it could not resolve.
    Renderer: (props: { onError: (reported: Array<{ message?: string }>) => void; response: string }) => {
      rounds.responses.push(props.response)
      // The stub reports once, on its first render: the effect depends on the callback it calls,
      // so the callback is named here instead of reached through `props` inside the effect.
      const { onError } = props

      useEffect(() => {
        if (rounds.errors === 0) {
          rounds.errors += 1
          onError([{ message: 'Unknown component "Broken"' }])
        }
      }, [onError])

      return createElement('div', { 'data-openui-stub': props.response })
    },
    // The Intelligent UI surface's extensions register through these; the stub
    // surface only needs them to exist.
    defineAction: () => ({}),
    defineComponent: () => ({}),
    tagSchemaId: () => ({}),
    reactive: (value: unknown) => value
  }
})

vi.mock('@openuidev/intelligent-ui-library', async () => {
  const { createElement } = await import('react')

  return {
    ThemeProvider: (props: { children?: unknown }) => createElement('div', null, props.children as never),
    library: { extend: () => ({}) }
  }
})

/** Three statements, the middle one the library cannot draw. */
const PROGRAM = ['Chart({ title: "Pendapatan" })', 'Broken(:::', 'Table({ rows: 3 })'].join('\n')

const PROSE = 'the answer, as prose'

const draw = (lang: string) =>
  render(
    <OpenUiChatSurface fallback={<p>{PROSE}</p>} kind="chart" lang={lang} sessionId="session-1" />
  )

const lastResponse = () => rounds.responses[rounds.responses.length - 1] ?? ''

beforeEach(() => {
  rounds.errors = 0
  rounds.responses = []
})

afterEach(() => {
  cleanup()
})

describe('a card whose program the library refuses', () => {
  it('keeps the card when one statement in the middle fails', async () => {
    const { container } = draw(PROGRAM)

    // The card draws first, with the whole program.
    await waitFor(() => expect(container.querySelector('[data-openui="card"]')).not.toBeNull())
    expect(rounds.responses[0]).toBe(PROGRAM)

    // The library then refuses the middle statement. The card has to survive
    // it: the prose stays out, and the statements that remain still reach the
    // library instead of the whole card being traded for an answer in words.
    await waitFor(() => expect(rounds.responses.length).toBeGreaterThan(1))

    expect(container.querySelector('[data-openui="card"]')).not.toBeNull()
    expect(container.querySelector('[data-openui="rejected"]')).toBeNull()
    expect(container.textContent).not.toContain(PROSE)
    expect(lastResponse()).toContain('Chart(')
    expect(lastResponse().split('\n')).toHaveLength(PROGRAM.split('\n').length - 1)
  })

  it('hands the parser an escaped quote instead of a broken string', async () => {
    // A card whose text carries a quote arrives escaped, the way the program wrote it. Unescaping it
    // here used to hand the parser `Markdown("He said "hello" on the call")`: a string that ends at the
    // second quote, and a program the library refuses. The card is what the reader was sent, so the
    // escape has to survive the trip.
    const quoted = 'root = Markdown("He said \\"hello\\" on the call")'
    const { container } = draw(quoted)

    await waitFor(() => expect(container.querySelector('[data-openui="card"]')).not.toBeNull())

    expect(lastResponse()).toBe(quoted)
    expect(lastResponse()).toContain('\\"hello\\"')
  })

  it('falls back to the prose only when nothing is left to draw', async () => {
    const { container } = draw('Broken(:::')

    // Nothing can be drawn, so the reader gets the answer in words. The card is
    // gone: the fallback stands in, exactly as it did before this patch.
    await waitFor(() => expect(container.textContent).toContain(PROSE))
    expect(container.querySelector('[data-openui="card"]')).toBeNull()
  })
})
