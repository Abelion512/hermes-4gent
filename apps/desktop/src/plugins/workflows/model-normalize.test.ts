import { expect, it } from 'vitest'

import { normalizeWorkflow, stepTitle, type Workflow } from '@hermes/shared/workflows/model'

it('a step that arrived without a config still renders, and opening the workflow gives it one', () => {
  // The backend defaults a missing config to {} and accepts a trigger without one, so a workflow
  // saved by the API or another client can arrive like this and used to throw while rendering.
  const workflow = {
    id: 'graph',
    name: 'Graph',
    scenario: {
      version: 1,
      edges: [],
      steps: [{ id: 'trigger', kind: 'trigger', position: { x: 21, y: 27 } }]
    }
  } as unknown as Workflow

  expect(stepTitle(workflow.scenario.steps[0])).toBe('Trigger')

  const opened = normalizeWorkflow(workflow)

  expect(opened.scenario.steps[0].config).toEqual({})
  expect(opened.scenario.steps[0].position).toEqual({ x: 21, y: 27 })
})
