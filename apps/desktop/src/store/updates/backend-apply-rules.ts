/**
 * The rules that decide what a backend apply may claim: whether a receipt proves this run, whether
 * the reported build is already the update, and whether the follow loop was cancelled.
 *
 * Pure predicates, no atoms: they moved out of `store/updates.ts` so that file stays inside its
 * line cap, and so each rule can be read without the store around it.
 */
import { updateDebt } from '@hermes/shared'

import type { ResolvedOwner } from '@/api/client'
import type { DesktopUpdateStatus } from '@/global'
import type { getActionStatus } from '@/hermes'
import { translateNow } from '@/i18n'
import { backendWaitCancelGeneration } from '@/store/backend-update-wait'
import type { BackendUpdateCheckResponse, UpdateReceiptSummary } from '@/types/hermes'

export function owedMessage(receipt: UpdateReceiptSummary | undefined, actionId: string | undefined): string | null {
  const debt = updateDebt(receipt, actionId)

  if (!debt) {
    return null
  }

  return [debt.followups && translateNow('updates.applyStatus.owed', debt.followups), debt.userAction]
    .filter(Boolean)
    .join(' ')
}

/** The build a check reports as current: the evidence that an update already landed. */
export function buildIsCurrent(status: DesktopUpdateStatus | null): boolean {
  return Boolean(status) && !status?.error && !status?.updateAvailable && (status?.behind ?? 0) === 0
}

export function completedAfterRestart(
  status: Awaited<ReturnType<typeof getActionStatus>>,
  actionId: string | undefined
): boolean {
  return !!actionId && status.lines.some(line => line === `=== hermes-update completed ${actionId} ===`)
}

/** Whether the durable update receipt attached to the status proves the
 *  outcome of THIS apply (#91277 bullet 3). Only a finished receipt whose
 *  run started at-or-after we kicked the update off counts — an older
 *  receipt describes a previous update, and a still-running one proves
 *  nothing yet. The 60s slack absorbs client/backend clock skew. */
export function receiptProvesOutcome(
  status: Awaited<ReturnType<typeof getActionStatus>>,
  applyStartedAtMs: number,
  actionId: string | undefined
): boolean {
  const receipt = status.receipt

  if (!receipt || !receipt.finished_at || !receipt.started_at) {
    return false
  }

  if (receipt.outcome !== 'success' && receipt.outcome !== 'partial' && receipt.outcome !== 'failed') {
    return false
  }

  // A backend that records the writing action (null for a CLI run) proves
  // identity directly: another action's success cannot certify this one.
  if (actionId && receipt.action_id !== undefined) {
    return receipt.action_id === actionId
  }

  const startedMs = Date.parse(receipt.started_at)

  return Number.isFinite(startedMs) && startedMs >= applyStartedAtMs - 60_000
}

export function legacyBackendReachedTarget(
  status: BackendUpdateCheckResponse,
  targetSha: string | undefined,
  previousVersion: string | undefined
): boolean {
  if (status.behind === 0) {
    return true
  }

  if (previousVersion && status.current_version !== previousVersion) {
    return true
  }

  return !!targetSha && !!status.commits?.length && !status.commits.some(commit => commit.sha === targetSha)
}

export function isBackendFollowCancelled(cancelGen: number): boolean {
  return backendWaitCancelGeneration() !== cancelGen
}

export function explicitOwner(owner?: ResolvedOwner): ResolvedOwner | undefined {
  return owner && (owner.connectionId !== null || owner.profile !== null) ? owner : undefined
}

