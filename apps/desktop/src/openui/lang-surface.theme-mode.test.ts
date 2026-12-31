// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest'

import { readThemeMode } from './lang-surface'

const root = () => document.documentElement

afterEach(() => {
  delete root().dataset.hermesMode
  delete root().dataset.theme
  delete root().dataset.colorScheme
  root().classList.remove('dark', 'theme-dark')
  vi.unstubAllGlobals()
})

describe('the surface reads the mode the app is drawn in', () => {
  it('prefers data-hermes-mode over every other declaration', () => {
    root().dataset.hermesMode = 'dark'
    root().dataset.theme = 'light'
    root().classList.add('theme-dark')
    vi.stubGlobal('matchMedia', () => ({ matches: false }))

    expect(readThemeMode()).toBe('dark')

    root().dataset.hermesMode = 'light'
    root().dataset.theme = 'dark'
    root().classList.add('dark')

    expect(readThemeMode()).toBe('light')
  })

  it('falls back to data-theme when the app mode is missing', () => {
    root().dataset.theme = 'dark'
    vi.stubGlobal('matchMedia', () => ({ matches: false }))

    expect(readThemeMode()).toBe('dark')
  })

  it('falls back to the colour scheme class, then to prefers-color-scheme', () => {
    root().classList.add('theme-dark')
    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    expect(readThemeMode()).toBe('dark')

    root().classList.remove('theme-dark')
    vi.stubGlobal('matchMedia', (query: string) => ({ matches: query === '(prefers-color-scheme: dark)' }))
    expect(readThemeMode()).toBe('dark')

    vi.stubGlobal('matchMedia', () => ({ matches: false }))
    expect(readThemeMode()).toBe('light')
  })
})
