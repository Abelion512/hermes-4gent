// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { group } from '@/components/pane-shell/tree/model'

/**
 * A session tile's pane lives in the LAYOUT TREE, and the tree is stored per
 * interface mode × shell (lib/layout-persistence.ts). Tiles were stored per
 * backend only, so one canvas's tab list leaked into the other: the classic
 * shell's Bot tab counted as "already open" on the redesign's canvas, which
 * suppressed portalMainCopyIsOpen's dedupe (same chat rendered beside main) and
 * made focusOpenSession front the stray tile instead of main.
 */

const shellKey = 'hermes.desktop.agentShell.v1'

const ids = (tiles: { storedSessionId: string }[]) => tiles.map(tile => tile.storedSessionId)

/** A window launch on `shell`. The stores cache the arrangement they booted in, exactly as the
 *  window does, so every launch re-imports them; `fresh: false` keeps the persisted tabs. */
async function launch(shell: 'classic' | 'portal', { fresh = true } = {}) {
  vi.resetModules()

  if (fresh) {
    window.localStorage.clear()
  }

  window.localStorage.setItem(shellKey, shell === 'portal' ? 'true' : 'false')
  window.history.replaceState(null, '', '/')

  const states = await import('./session-states')
  const shellVariant = await import('./shell-variant')
  const session = await import('./session')
  const tree = await import('@/components/pane-shell/tree/store')

  // Every window declares its default tree at boot (declareDefaultTree), so a shell switch lands on
  // a tree that holds the workspace zone — Portal's dedupe reads it.
  tree.declareDefaultTree(group(['workspace']))

  return { session, shellVariant, states, tree }
}

const openBotTile = (states: Awaited<ReturnType<typeof launch>>['states'], storedSessionId: string) =>
  states.openSessionTile(storedSessionId, 'right', undefined, undefined, {
    workspaceMode: 'bots',
    workspaceOwnerKey: 'bot-1'
  })

afterEach(() => {
  window.localStorage.clear()
  window.history.replaceState(null, '', '/')
  vi.resetModules()
})

describe('session tiles across shell switches', () => {
  it("shows a tab only on the canvas that owns its pane", async () => {
    const app = await launch('classic')

    openBotTile(app.states, 'bot-chat')
    expect(ids(app.states.$sessionTiles.get())).toEqual(['bot-chat'])

    // The Settings switch: classic → portal.
    app.shellVariant.setPortalPreferred(true)
    expect(ids(app.states.$sessionTiles.get())).toEqual([])

    // …and back: the classic canvas gets its own tab back.
    app.shellVariant.setPortalPreferred(false)
    expect(ids(app.states.$sessionTiles.get())).toEqual(['bot-chat'])
  })

  it("does not count the other shell's tab as the chat already open beside main", async () => {
    const app = await launch('classic')

    openBotTile(app.states, 'bot-chat')
    expect(ids(app.states.$sessionTiles.get())).toEqual(['bot-chat'])

    app.shellVariant.setPortalPreferred(true)
    app.session.$selectedStoredSessionId.set('bot-chat')

    // Portal's workspace already shows this chat. The classic tab has no pane on
    // this canvas, so the open must front main — not adopt that tab next to it.
    openBotTile(app.states, 'bot-chat')
    expect(app.states.$sessionTiles.get()).toEqual([])
  })

  it('keeps both canvases tabs through a relaunch', async () => {
    const classic = await launch('classic')
    openBotTile(classic.states, 'classic-bot')

    classic.shellVariant.setPortalPreferred(true)
    openBotTile(classic.states, 'portal-bot')
    expect(ids(classic.states.$sessionTiles.get())).toEqual(['portal-bot'])

    // One bucket per profile holds both canvases' tabs; each relaunch sees its own.
    const relaunchedPortal = await launch('portal', { fresh: false })
    expect(ids(relaunchedPortal.states.$sessionTiles.get())).toEqual(['portal-bot'])

    const relaunchedClassic = await launch('classic', { fresh: false })
    expect(ids(relaunchedClassic.states.$sessionTiles.get())).toEqual(['classic-bot'])
  })
})
