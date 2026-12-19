/**
 * The dismiss cooldowns behind the update, contract-skew and install-method toasts.
 *
 * Each warning is re-derived from every session or status read, so closing one has to persist a
 * window instead of living in memory: without it the toast re-popped on the next thread the user
 * opened. Pure storage helpers, no atoms — they moved out of `store/updates.ts` to keep that file
 * inside its line cap.
 */
import type { DesktopUpdateStatus } from '@/global'
import { persistString, storedString } from '@/lib/storage'

const UPDATE_TOAST_SNOOZE_KEY = 'hermes:update-toast-snooze-until'
const UPDATE_TOAST_COOLDOWN_MS = 24 * 60 * 60 * 1000

export function snoozeUpdateToast(): void {
  persistString(UPDATE_TOAST_SNOOZE_KEY, String(Date.now() + UPDATE_TOAST_COOLDOWN_MS))
}

export function isUpdateToastSnoozed(): boolean {
  const until = Number(storedString(UPDATE_TOAST_SNOOZE_KEY) || 0)

  return Number.isFinite(until) && Date.now() < until
}

export const SKEW_TOAST_SNOOZE_KEY = 'hermes:backend-skew-toast-snooze-until'
export const GUI_SKEW_TOAST_SNOOZE_KEY = 'hermes:gui-skew-toast-snooze-until'
const SKEW_TOAST_COOLDOWN_MS = 24 * 60 * 60 * 1000

export function snoozeSkewToast(): void {
  persistString(SKEW_TOAST_SNOOZE_KEY, String(Date.now() + SKEW_TOAST_COOLDOWN_MS))
}

export function isSkewToastSnoozed(): boolean {
  const until = Number(storedString(SKEW_TOAST_SNOOZE_KEY) || 0)

  return Number.isFinite(until) && Date.now() < until
}

export function snoozeGuiSkewToast(): void {
  persistString(GUI_SKEW_TOAST_SNOOZE_KEY, String(Date.now() + SKEW_TOAST_COOLDOWN_MS))
}

export function isGuiSkewToastSnoozed(): boolean {
  const until = Number(storedString(GUI_SKEW_TOAST_SNOOZE_KEY) || 0)

  return Number.isFinite(until) && Date.now() < until
}

const INSTALL_METHOD_TOAST_SNOOZE_KEY = 'hermes:install-method-toast-snooze-until'
const INSTALL_METHOD_TOAST_COOLDOWN_MS = 24 * 60 * 60 * 1000

export function snoozeInstallMethodToast(): void {
  persistString(INSTALL_METHOD_TOAST_SNOOZE_KEY, String(Date.now() + INSTALL_METHOD_TOAST_COOLDOWN_MS))
}

export function isInstallMethodToastSnoozed(): boolean {
  const until = Number(storedString(INSTALL_METHOD_TOAST_SNOOZE_KEY) || 0)

  return Number.isFinite(until) && Date.now() < until
}

/** Which retired-channel revision the discontinued notice was dismissed for. */
export function discontinuedDismissKey(retirement: NonNullable<DesktopUpdateStatus['retirement']>): string {
  return `${retirement.destination}@${retirement.version}`
}
