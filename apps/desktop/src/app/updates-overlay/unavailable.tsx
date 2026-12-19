/**
 * The updates window's two non-pitch states: the About page's state, and the app-installer
 * check-unknown state.
 *
 * Neither is the install pitch, so they live here instead of inside `UpdatesOverlayIdleView`:
 * the component keeps the decision ("is this the pitch or not?") and this module keeps the
 * views, their branches and the channel link they both carry.
 */
import type { ReactNode } from 'react'

import { SETTINGS_ROUTE } from '@/app/routes'
import { SETTING_IDS } from '@/app/settings/settings-manifest'
import { settingsSearchTargetQuery } from '@/app/settings/settings-search'
import { SyncStatusCard } from '@/components/sync-status-card'
import { Button } from '@/components/ui/button'
import { DialogTitle } from '@/components/ui/dialog'
import { UpdateStatusCard, VersionHero } from '@/components/update-status'
import { VersionDetails } from '@/components/version-details'
import type { DesktopUpdateStatus, DesktopVersionInfo } from '@/global'
import { useI18n } from '@/i18n'
import { AlertCircle } from '@/lib/icons'
import type { UpdateTarget } from '@/lib/update-copy'
import type { BackendUpdateWaitState } from '@/store/backend-update-wait'
import { retryBackendUpdatePreflight, setUpdateOverlayOpen } from '@/store/updates'
import { sourceUpdateChannel } from '@/store/updates-channel'

import { BackendUpdatePreflightNotice } from '../backend-update-wait-panel'

/** Which non-pitch view this status asks for, or null when the status is an update to offer. */
export function updateUnavailableKind(
  status: DesktopUpdateStatus,
  updateAvailable: boolean
): 'app-installer-unknown' | 'about' | null {
  // App-installer check-unknown (OS checker unavailable): NOT "no updates" and NOT a generic
  // error — the OS also installs updates automatically on restart (it re-reads the .appinstaller
  // feed on every launch), so the honest view names that path. Only this mechanism gets it.
  if (status.mechanism === 'app-installer' && status.error && !status.updateAvailable) {
    return 'app-installer-unknown'
  }

  // Everything that is NOT the install pitch — unsupported, check error, and already-latest — is
  // exactly the About page's state: the shared hero + status card, so the two surfaces cannot
  // drift. The card owns the check/retry actions (its "Check now" covers the old Try-again button).
  if (!status.supported || status.error || !updateAvailable) {
    return 'about'
  }

  return null
}

/** The About-style version block, with the channel link only where Settings offers a selector. */
function IdleVersionDetails({
  channelAction,
  status,
  target,
  version
}: {
  channelAction: ReactNode
  status: DesktopUpdateStatus
  target: UpdateTarget
  version: DesktopVersionInfo | null
}) {
  if (!version) {
    return null
  }

  return (
    <VersionDetails
      channelAction={sourceUpdateChannel(status, target) ? channelAction : undefined}
      target={target}
      version={version}
    />
  )
}

function BackendPreflightStatusFallback({
  backendWait,
  onForceInstall,
  onInstall,
  onLater,
  target
}: {
  backendWait: BackendUpdateWaitState
  onForceInstall?: () => void
  onInstall: () => void
  onLater: () => void
  target: UpdateTarget
}) {
  const { t } = useI18n()

  const hasError = Boolean(backendWait.preflightError)

  if (
    target !== 'backend' ||
    !backendWait.preflightInstallPending ||
    (!hasError && backendWait.preflightWork.length === 0) ||
    !onForceInstall
  ) {
    return null
  }

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-3">
      <BackendUpdatePreflightNotice
        error={backendWait.preflightError}
        forcing={backendWait.forcing}
        items={backendWait.preflightWork}
        loading={backendWait.preflightLoading}
        onForceUpdate={onForceInstall}
        onRetry={retryBackendUpdatePreflight}
        owner={backendWait.preflightOwner}
        ownerMode={backendWait.preflightOwnerMode}
      />
      <div className="grid gap-2">
        {!hasError && (
          <Button className="font-semibold" disabled={backendWait.preflightLoading} onClick={onInstall} size="lg">
            {t.updates.wait.updateWhenIdle}
          </Button>
        )}
        <Button className="font-medium" onClick={onLater} type="button" variant="text">
          {t.updates.maybeLater}
        </Button>
      </div>
    </div>
  )
}

export function UpdatesUnavailableView({
  backendWait,
  kind,
  onForceInstall,
  onInstall,
  onLater,
  onRetryCheck,
  status,
  target,
  version
}: {
  backendWait: BackendUpdateWaitState
  kind: 'app-installer-unknown' | 'about'
  onForceInstall?: () => void
  onInstall: () => void
  onLater: () => void
  onRetryCheck: () => void
  status: DesktopUpdateStatus
  target: UpdateTarget
  version: DesktopVersionInfo | null
}) {
  const { t } = useI18n()
  const u = t.updates

  // The channel is chosen in Settings (with its confirm step); here it is named, with a way there.
  const changeChannel = (
    <button
      className="text-primary underline-offset-2 hover:underline"
      onClick={() => {
        setUpdateOverlayOpen(false)
        window.location.hash = `#${SETTINGS_ROUTE}?${settingsSearchTargetQuery({ view: 'about', setting: SETTING_IDS.about.updates })}`
      }}
      type="button"
    >
      {t.settings.about.channel.change}
    </button>
  )

  const hero = (
    <VersionHero
      renderHeading={heading => <DialogTitle className="text-lg font-semibold tracking-tight">{heading}</DialogTitle>}
      target={target}
      version={version}
    />
  )

  if (kind === 'app-installer-unknown') {
    return (
      <div className="grid gap-4 px-6 pb-6 pt-1 pr-8">
        {hero}
        <div className="flex flex-col items-center gap-2 text-center">
          <AlertCircle className="size-6 text-muted-foreground" />
          <p className="text-sm font-medium">{u.checkUnknownTitleAppInstaller}</p>
          <p className="max-w-prose text-sm leading-5 text-muted-foreground">{u.checkUnknownBodyAppInstaller}</p>
        </div>
        <Button onClick={onRetryCheck} size="sm">
          {u.tryAgain}
        </Button>
        <IdleVersionDetails channelAction={changeChannel} status={status} target={target} version={version} />
      </div>
    )
  }

  return (
    <div className="grid min-w-0 grid-cols-[minmax(0,1fr)] gap-4 px-6 pb-6 pt-1 pr-8">
      {hero}
      <UpdateStatusCard target={target} version={version} />
      <BackendPreflightStatusFallback
        backendWait={backendWait}
        onForceInstall={onForceInstall}
        onInstall={onInstall}
        onLater={onLater}
        target={target}
      />
      <SyncStatusCard />
      <IdleVersionDetails channelAction={changeChannel} status={status} target={target} version={version} />
    </div>
  )
}
