'use client'

import { useStore } from '@nanostores/react'
import { type FC, memo, useMemo } from 'react'

import { useSessionView } from '@/app/chat/session-view'
import { SCAFFOLD_META_CLASS } from '@/components/chat/scaffold-row'
import { useI18n } from '@/i18n'
import { useStoresSelector } from '@/lib/use-session-slice'
import { cn } from '@/lib/utils'
import { ToolCallCard, useVisualToolCalls } from '@/openui/tool-call-card'
import { delegateLang, type ToolCallState } from '@/openui/tool-call-program'
import { $delegationOutcomesBySession, $settledSubagentsBySession, $subagentsBySession } from '@/store/subagents'

import {
  applyDelegationOutcomes,
  delegateProgress,
  type DelegateRow,
  delegateRowsFromCall,
  mergeDelegateRows,
  settledOutcomesForCall
} from './delegate-model'
import type { ToolPart } from './fallback-model'
import { WorkTaskList, type WorkTaskRowModel, workTaskStatus } from './work-task'

const rowTasks = new WeakMap<DelegateRow, WorkTaskRowModel>()

/** The task-list view of a row; the same row gives the same object, so its task row can skip a render. */
function taskOf(row: DelegateRow): WorkTaskRowModel {
  const known = rowTasks.get(row)

  if (known) {
    return known
  }

  const task: WorkTaskRowModel = {
    activity: row.activity,
    ...(row.durationSeconds !== undefined ? { durationSeconds: row.durationSeconds } : {}),
    goal: row.goal,
    id: row.id,
    ...(row.sessionId ? { sessionId: row.sessionId } : {}),
    status: workTaskStatus(row.status)
  }

  rowTasks.set(row, task)

  return task
}

const DELEGATION_STORES = [$subagentsBySession, $settledSubagentsBySession, $delegationOutcomesBySession]

// One shared empty slice, so an absent session compares equal between reads.
const EMPTY: readonly never[] = []

const sliceOf = <T,>(map: Record<string, T[] | undefined>, sessionId: null | string): readonly T[] =>
  (sessionId ? map[sessionId] : undefined) ?? EMPTY

/**
 * One call's rows, live state included. Every child of the session publishes
 * through the same slices, so a write to one of them joins the rows again, but
 * the previous array comes back while this card's own rows are unchanged:
 * another call's progress costs a finished card a lookup, not a render.
 */
function useDelegateRows(args: unknown, result: unknown, toolCallId: string | undefined): readonly DelegateRow[] {
  const sessionId = useStore(useSessionView().$runtimeId)

  const read = useMemo(() => {
    const called = delegateRowsFromCall(args, result, toolCallId)
    let rows: readonly DelegateRow[] = []
    let seen: readonly (readonly unknown[])[] = []

    return () => {
      const live = sliceOf($subagentsBySession.get(), sessionId)
      // A finished child pruned from the live list at a turn boundary still settles its row.
      const settled = sliceOf($settledSubagentsBySession.get(), sessionId)
      // After a renderer reload: how this session's background tasks ended, by exact call + task.
      const outcomes = sliceOf($delegationOutcomesBySession.get(), sessionId)

      if (seen[0] === live && seen[1] === settled && seen[2] === outcomes) {
        return rows
      }

      seen = [live, settled, outcomes]

      const next = applyDelegationOutcomes(
        mergeDelegateRows(called, [...live, ...settledOutcomesForCall(settled, called, toolCallId)], toolCallId),
        outcomes
      )

      if (next.length !== rows.length || next.some((row, index) => row !== rows[index])) {
        rows = next
      }

      return rows
    }
  }, [args, result, sessionId, toolCallId])

  return useStoresSelector(DELEGATION_STORES, read)
}

/**
 * One line over a multi-task card: how many of the call's children have
 * settled, how many run, how many still wait. A 40-file fan-out run a few at a
 * time is a long list; this is the part you read without scrolling it.
 */
function DelegateProgressLine({ rows }: { rows: readonly DelegateRow[] }) {
  const { t } = useI18n()
  const copy = t.assistant.tool
  const { cancelled, done, running, total, waiting } = delegateProgress(rows)

  const parts = [
    copy.delegateDone(done, total),
    running > 0 ? copy.delegateRunning(running) : '',
    waiting > 0 ? copy.delegateWaiting(waiting) : '',
    cancelled > 0 ? copy.delegateCancelled(cancelled) : ''
  ].filter(Boolean)

  return (
    <div className={cn(SCAFFOLD_META_CLASS, 'px-1')} data-conversation-scaffold="" data-slot="delegate-progress">
      {parts.join(' · ')}
    </div>
  )
}

/**
 * A `delegate_task` call, as the fan-out it is.
 *
 * The generic tool row can only say "Delegated 2 tasks" and hand over a blob
 * of JSON — the work itself happens in child sessions the transcript never
 * sees. This lists those children by the goals the user gave, each with its
 * own status in words and its activity folded underneath.
 *
 * The same list is what a settled turn's work summary shows: a running fan-out
 * stays open, and once every child finishes the summary folds the list into
 * "2 tasks complete".
 */
export const DelegateTool: FC<Pick<ToolPart, 'args' | 'result' | 'toolCallId'>> = memo(function DelegateTool({
  args,
  result,
  toolCallId
}) {
  const rows = useDelegateRows(args, result, toolCallId)
  const tasks = useMemo(() => rows.map(taskOf), [rows])
  const visual = useVisualToolCalls()
  const { t } = useI18n()
  const work = t.assistant.thread.work
  const copy = t.assistant.tool

  // Visual mode draws the fan-out as one library card: a row per child, its goal
  // in the user's own words and its state as a badge. Native keeps the task list.
  //
  // The count and the progress line are built outside the card because they are
  // also the words the card falls back to when the library's chunk is missing or
  // the program fails: a call that delegated work must never read as a call that
  // did nothing.
  const progress = useMemo(() => delegateProgress(rows), [rows])
  // The one progress line says the same things the native line says: how many
  // children still wait and how many were cancelled are part of the answer, and
  // dropping them made a stalled or cancelled fan-out read as work in flight.
  const progressLine = useMemo(
    () =>
      [
        progress.running > 0 ? copy.delegateRunning(progress.running) : '',
        progress.waiting > 0 ? copy.delegateWaiting(progress.waiting) : '',
        progress.cancelled > 0 ? copy.delegateCancelled(progress.cancelled) : ''
      ]
        .filter(Boolean)
        .join(' · '),
    [copy, progress]
  )
  const title = copy.delegateDone(progress.done, progress.total)

  const lang = useMemo(() => {
    const stateOf = (status: WorkTaskRowModel['status']): ToolCallState =>
      status === 'complete' ? 'done' : status === 'failed' ? 'error' : 'running'
    const labelOf = (status: WorkTaskRowModel['status']): string =>
      status === 'complete'
        ? work.complete
        : status === 'failed'
          ? work.failed
          : status === 'dispatched' || status === 'queued'
            ? work.dispatched
            : work.checking

    return delegateLang({
      progress: progressLine,
      rows: tasks.map(task => ({ goal: task.goal, state: stateOf(task.status), stateLabel: labelOf(task.status) })),
      title
    })
  }, [progressLine, tasks, title, work])

  if (tasks.length === 0) {
    return null
  }

  if (visual) {
    return (
      <div data-delegate-card="" data-slot="tool-block">
        <ToolCallCard fallback={progressLine ? `${title} · ${progressLine}` : title} lang={lang} />
      </div>
    )
  }

  return (
    <div data-delegate-card="" data-slot="tool-block">
      {rows.length > 1 && <DelegateProgressLine rows={rows} />}
      <WorkTaskList tasks={tasks} />
    </div>
  )
})
