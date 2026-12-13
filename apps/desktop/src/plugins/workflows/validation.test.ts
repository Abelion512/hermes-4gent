import { expect, it } from 'vitest'

import { identifierError, integerError, nameError } from '@hermes/shared/workflows/validation'

it('accepts ids the gateway accepts and rejects the rest', () => {
  expect(identifierError('default')).toBeNull()
  expect(identifierError('out_1')).toBeNull()
  expect(identifierError('a')).toBeNull()
  expect(identifierError('')).not.toBeNull()
  expect(identifierError('_lead')).not.toBeNull()
  expect(identifierError('has space')).not.toBeNull()
  expect(identifierError('x'.repeat(65))).not.toBeNull()
})

it('reports a duplicate or reserved output name', () => {
  expect(nameError('b', ['a'])).toBeNull()
  expect(nameError('a', ['a', 'b'])).toContain('already used')
  expect(nameError('default', [], ['default'])).toContain('reserved')
})

it('accepts only whole numbers inside the gateway range', () => {
  expect(integerError('1', 1, 100)).toBeNull()
  expect(integerError('100', 1, 100)).toBeNull()
  expect(integerError('0', 1, 100)).toContain('1 to 100')
  expect(integerError('101', 1, 100)).toContain('1 to 100')
  expect(integerError('1.5', 1, 100)).toContain('whole number')
  expect(integerError('', 1, 100)).toContain('whole number')
})
