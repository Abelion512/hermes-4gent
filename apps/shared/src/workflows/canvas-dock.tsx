import type { ComponentProps } from 'react'

import type { HistoryCommands } from './draft-history'
import { useWorkflowHost } from './host'
import { KIND_LABEL, type StepKind } from './model'

export const STEP_DRAG_TYPE = 'application/x-hermes-workflow-step'
const STEP_TYPES = ['schedule', 'webhook', 'script', 'if', 'switch', 'agent', 'approval', 'wait', 'loop'] as const satisfies readonly StepKind[]
export type AddableStep = typeof STEP_TYPES[number]

const STEP_ICON: Record<AddableStep, string> = {
  schedule: 'calendar', webhook: 'broadcast', script: 'code', if: 'git-branch', switch: 'type-hierarchy-sub', agent: 'hubot', approval: 'pass', wait: 'watch', loop: 'sync'
}

/** Decode a step from a drag that began in the workflow dock. */
export function draggedStep(data: DataTransfer): AddableStep | undefined {
  return STEP_TYPES.find(kind => kind === data.getData(STEP_DRAG_TYPE))
}

interface CanvasIconProps extends ComponentProps<'button'> {
  icon: string
  label: string
  tip?: string
  flip?: boolean
}

/** Use the app tooltip while keeping the native button's focus, drag, and accessible name. */
function CanvasIcon({ icon, label, tip = label, flip, ...button }: CanvasIconProps) {
  const { Button, Icon, Tip } = useWorkflowHost()
  return <Tip label={tip}>
    <Button {...button} aria-label={label} icon type="button">
      <Icon className={flip ? 'workflows-flip-icon' : undefined} name={icon} size="1.05rem" />
    </Button>
  </Tip>
}

interface CanvasDockProps {
  add: (kind: AddableStep) => void
  format: () => void
  full: boolean
  history: HistoryCommands
}

/** Offer step creation by click, keyboard, or drag, followed by graph-editing actions. */
export function CanvasDock({ add, format, full, history }: CanvasDockProps) {
  return <div aria-label="Canvas tools" className="workflows-dock" role="toolbar">
    {STEP_TYPES.map(kind => <CanvasIcon disabled={full} draggable={!full} icon={STEP_ICON[kind]}
      key={kind} label={`Add ${KIND_LABEL[kind]} step`} onClick={() => add(kind)} onDragStart={event => {
        event.dataTransfer.setData(STEP_DRAG_TYPE, kind)
        event.dataTransfer.effectAllowed = 'copy'
      }}
      tip={KIND_LABEL[kind]} />)}
    <span aria-hidden="true" className="workflows-dock-rule" />
    <CanvasIcon icon="layout" label="Format" onClick={format} tip="Format workflow" />
    <CanvasIcon aria-keyshortcuts="Control+Z Meta+Z" disabled={!history.canUndo} flip icon="redo" label="Undo"
      onClick={history.undo} tip="Undo (Ctrl/Cmd+Z)" />
    <CanvasIcon aria-keyshortcuts="Control+Shift+Z Meta+Shift+Z Control+Y" disabled={!history.canRedo} icon="redo" label="Redo"
      onClick={history.redo} tip="Redo (Ctrl/Cmd+Shift+Z)" />
  </div>
}

interface CanvasNavigationProps {
  zoom: number
  min: number
  max: number
  magnify: (direction: 1 | -1) => void
  fit: () => void
}

/** Keep the current zoom and framing commands visible without obstructing the editor. */
export function CanvasNavigation({ zoom, min, max, magnify, fit }: CanvasNavigationProps) {
  return <div aria-label="Canvas navigation" className="workflows-navigation" role="toolbar">
    <CanvasIcon disabled={zoom <= min} icon="zoom-out" label="Zoom out" onClick={() => magnify(-1)} tip="Zoom out (−)" />
    <output aria-label="Canvas zoom">{Math.round(zoom * 100)}%</output>
    <CanvasIcon disabled={zoom >= max} icon="zoom-in" label="Zoom in" onClick={() => magnify(1)} tip="Zoom in (+)" />
    <CanvasIcon icon="screen-full" label="Fit to view" onClick={fit} tip="Fit to view (0)" />
  </div>
}
