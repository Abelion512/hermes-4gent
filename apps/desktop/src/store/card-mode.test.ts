// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest'

import { $cardMode } from './card-mode'

const KEY = 'hermes.desktop.cardMode.v1'

describe('card mode preference', () => {
  beforeEach(() => {
    window.localStorage.clear()
    $cardMode.set('openui')
  })

  it('draws cards by default', () => {
    expect($cardMode.get()).toBe('openui')
  })

  it('remembers the plain mode a reader picked', () => {
    $cardMode.set('default')

    expect(window.localStorage.getItem(KEY)).toBe('default')
    expect($cardMode.get()).toBe('default')
  })

  it('reads anything it does not know as cards, never as a blank chat', () => {
    window.localStorage.setItem(KEY, 'nonsense')

    expect($cardMode.get()).toBe('openui')
  })
})
