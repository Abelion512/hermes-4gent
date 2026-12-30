import { describe, expect, it } from 'vitest'

import { delegateLang, TOOL_DETAIL_MAX, TOOL_TITLE_MAX, toolCallDetail, toolCallLang } from './tool-call-program'

describe('toolCallDetail', () => {
  it('summarizes an object as its first two non-empty entries', () => {
    expect(toolCallDetail({ command: 'pnpm test', cwd: '/repo', env: { A: '1' } })).toBe(
      'command: pnpm test · cwd: /repo'
    )
  })

  it('keeps a bare string as itself, on one line', () => {
    expect(toolCallDetail('ls\n-la')).toBe('ls -la')
  })

  it('is empty for a call with no arguments, so the card draws no argument line', () => {
    expect(toolCallDetail(undefined)).toBe('')
    expect(toolCallDetail({})).toBe('')
  })

  it('clips a long argument line instead of wrapping the card', () => {
    const detail = toolCallDetail({ command: 'x'.repeat(400) })

    expect(detail.length).toBeLessThanOrEqual(TOOL_DETAIL_MAX)
    expect(detail.endsWith('\u2026')).toBe(true)
  })
})

describe('toolCallLang', () => {
  it('draws a title, an argument line and the state badge', () => {
    const lang = toolCallLang({ detail: 'command: pnpm test', state: 'done', stateLabel: 'Complete', title: 'Ran bash' })

    expect(lang).toContain('root = Card([head, args], "soft", 2, 3)')
    expect(lang).toContain('Text("Ran bash", "sm", null, "semibold")')
    expect(lang).toContain('args = Text("command: pnpm test", "xs", "muted"')
    expect(lang).toContain('Badge("Complete", "success", "check")')
  })

  it('colours a running call and a failed one differently, and always says the word', () => {
    const running = toolCallLang({ detail: '', state: 'running', stateLabel: 'Checking', title: 'Reading file' })
    const failed = toolCallLang({ detail: '', state: 'error', stateLabel: 'Failed', title: 'Ran bash' })

    expect(running).toContain('Badge("Checking", "info", "loader-circle")')
    expect(failed).toContain('Badge("Failed", "danger", "x")')
  })

  it('omits the argument line rather than drawing an empty one', () => {
    const lang = toolCallLang({ detail: '', state: 'done', stateLabel: 'Complete', title: 'Read file' })

    expect(lang).toContain('root = Card([head], "soft", 2, 3)')
    expect(lang).not.toContain('args = ')
  })

  it('escapes the words it is given, so a quote or a brace cannot end a statement', () => {
    const lang = toolCallLang({
      detail: 'path: a"b{c}',
      state: 'done',
      stateLabel: 'Complete',
      title: 'Read "notes"'
    })

    expect(lang).toContain('Text("Read \\"notes\\"", "sm", null, "semibold")')
    expect(lang).toContain('args = Text("path: a\\"b{c}", "xs", "muted"')
  })

  it('returns null for a call with no title, so the caller keeps its native row', () => {
    expect(toolCallLang({ detail: 'x', state: 'done', stateLabel: 'Complete', title: '   ' })).toBeNull()
  })

  it('caps a title rather than growing the row', () => {
    const lang = toolCallLang({ detail: '', state: 'done', stateLabel: 'Complete', title: 'y'.repeat(400) })

    expect(lang).toContain('\u2026')
    expect(lang?.length).toBeLessThan(TOOL_TITLE_MAX + 200)
  })
})

describe('delegateLang', () => {
  const rows = [
    { goal: 'Rewrite the landing page', state: 'done' as const, stateLabel: 'Complete' },
    { goal: 'Check the tests', state: 'running' as const, stateLabel: 'Checking' },
    { goal: 'Open the pull request', state: 'error' as const, stateLabel: 'Failed' }
  ]

  it('draws one row per child, each with its own state', () => {
    const lang = delegateLang({ progress: '1 of 3 complete', rows, title: 'Delegated 3 tasks' })

    expect(lang).toContain('root = Card([head, tasks], "soft", 2, 3)')
    expect(lang).toContain('tasks = Col([t0, t1, t2], 2)')
    expect(lang).toContain('t0 = Row([Icon("check", "sm", "success"), Text("Rewrite the landing page", "sm"), Spacer(), Badge("Complete", "success")], 2, "center")')
    expect(lang).toContain('Badge("Checking", "info")')
    expect(lang).toContain('Badge("Failed", "danger")')
  })

  it('caps the list and says how many children it is not showing', () => {
    const many = Array.from({ length: 9 }, (_, index) => ({
      goal: `Task ${index}`,
      state: 'done' as const,
      stateLabel: 'Complete'
    }))
    const lang = delegateLang({ progress: '0 of 9 complete', rows: many, title: 'Delegated 9 tasks' })

    expect(lang).toContain('tasks = Col([t0, t1, t2, t3, t4, t5], 2)')
    expect(lang).toContain('more = Text("+3 more", "xs", "muted")')
    expect(lang).not.toContain('t6')
  })

  it('returns null when there is nothing to list', () => {
    expect(delegateLang({ progress: '', rows: [], title: 'Delegated 0 tasks' })).toBeNull()
  })
})
