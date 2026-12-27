import { useBackendRestartWatch } from '@/app/gateway/hooks/use-backend-restart-watch'
import { BackendDownDialog } from '@/components/backend-down-dialog'

/** The popup with its watch attached, so the shell mounts one element and owns no logic. */
export function BackendDownPrompt() {
  const watch = useBackendRestartWatch()

  return (
    <BackendDownDialog
      attempts={watch.attempts}
      onDismiss={watch.dismiss}
      onRestart={watch.restart}
      open={watch.open}
      restarting={watch.restarting}
    />
  )
}
