import { render, screen } from '@testing-library/react'
import { describe, expect, it } from 'vitest'

import { formatCelsius, formatLoad, stripWheelDelta } from './system-vitals-statusbar'

describe('host readouts on the status bar', () => {
  it('writes a missing temperature as a dash instead of a number', () => {
    expect(formatCelsius(null)).toBe('—')
    expect(formatCelsius(undefined)).toBe('—')
    expect(formatCelsius(47.4)).toBe('47°C')
  })

  it('writes a load average to two places, and a missing one as a dash', () => {
    expect(formatLoad(null)).toBe('—')
    expect(formatLoad(1.234)).toBe('1.23')
  })

  it('turns a wheel notch into a horizontal step: down goes right, up goes left', () => {
    expect(stripWheelDelta({ deltaX: 0, deltaY: 120 })).toBe(120)
    expect(stripWheelDelta({ deltaX: 0, deltaY: -120 })).toBe(-120)
  })

  it('honours a trackpad’s own horizontal delta over the vertical one', () => {
    expect(stripWheelDelta({ deltaX: 90, deltaY: 4 })).toBe(90)
  })
})
