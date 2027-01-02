import { describe, expect, it } from 'vitest'

import { choiceCardProgram, optionAction, optionSelected, submitMessageExpression } from './visual-choice-card'

const options = [
  { label: 'Okt', value: 'Okt' },
  { label: 'Jan', value: 'Jan' }
]

describe('visual choice card', () => {
  it('keeps one answer in single mode', () => {
    expect(optionAction('single', 'Okt')).toBe('@Set($pick, "Okt")')
    expect(optionSelected('single', 'Okt')).toBe('$pick == "Okt"')
    expect(submitMessageExpression('single')).toBe('"Pilihan: " + $pick')
  })

  it('keeps a list in multiple mode', () => {
    expect(optionAction('multiple', 'Okt')).toBe('@Set($picks, @Toggle($picks, "Okt"))')
    expect(optionSelected('multiple', 'Okt')).toBe('@Includes($picks, "Okt")')
    expect(submitMessageExpression('multiple')).toBe('"Pilihan: " + $picks')
  })

  it('nests the Row inside a Col so the selected state survives', () => {
    const program = choiceCardProgram({
      mode: 'single',
      options,
      submitLabel: 'Kirim',
      title: 'Pilih bulan'
    })

    expect(program).toContain('opt0 = Pressable([Col([Row([Text("Okt")], 2)])], @Set($pick, "Okt"), $pick == "Okt"')
    expect(program).toContain('send = Button("Kirim", @ToAssistant("Pilihan: " + $pick))')
    expect(program).toContain('status = Caption($status)')
    expect(program).toContain('root = Col([title, opt0, opt1, send, status], 3)')
  })

  it('draws nothing without a title or options', () => {
    expect(choiceCardProgram({ mode: 'single', options, submitLabel: 'Kirim', title: '  ' })).toBeNull()
    expect(choiceCardProgram({ mode: 'single', options: [], submitLabel: 'Kirim', title: 'x' })).toBeNull()
  })
})
