import { expect, it } from 'vitest'

import { caseRenames, danglingEdges, type Edge, type Step } from '@hermes/shared/workflows/model'

const switchStep: Step = { id: 'route', kind: 'switch', config: { cases: [
  { id: 'urgent', path: 'payload.priority', op: 'eq', value: 'high' },
  { id: 'normal', path: 'payload.priority', op: 'eq', value: 'low' }
] } }

it('maps a renamed case to the output it used to be', () => {
  const renames = caseRenames(switchStep.config, { cases: [
    { id: 'urgent-now', path: 'payload.priority', op: 'eq', value: 'high' },
    { id: 'normal', path: 'payload.priority', op: 'eq', value: 'low' }
  ] })
  expect([...renames]).toEqual([['urgent', 'urgent-now']])
})

it('renames nothing when a case is added or removed', () => {
  expect(caseRenames(switchStep.config, { cases: [{ id: 'normal', path: 'p', op: 'eq', value: '' }] }).size).toBe(0)
  expect(caseRenames(switchStep.config, { cases: [
    { id: 'urgent', path: 'p', op: 'eq', value: '' }, { id: 'normal', path: 'p', op: 'eq', value: '' },
    { id: 'later', path: 'p', op: 'eq', value: '' }
  ] }).size).toBe(0)
})

it('reports a connection whose output the source no longer offers', () => {
  const edges: Edge[] = [
    { source: 'route', target: 'notify', sourceHandle: 'urgent' },
    { source: 'route', target: 'archive', sourceHandle: 'deleted' },
    { source: 'route', target: 'log', sourceHandle: 'default' }
  ]
  expect(danglingEdges([switchStep], edges).map(edge => edge.target)).toEqual(['archive'])
})
