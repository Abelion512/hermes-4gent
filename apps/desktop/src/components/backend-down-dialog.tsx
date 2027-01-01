import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle
} from '@/components/ui/dialog'
import { useI18n } from '@/i18n'

/**
 * The popup for a backend that stopped answering.
 *
 * Deliberately dumb: `backendRestartAction` decides whether it is up and what to do, and this only
 * draws it. The one thing it owns is honesty — it says a restart is running while one is, and it
 * says so when the automatic attempts already failed, so the button is never a blind retry.
 */
export interface BackendDownDialogProps {
  open: boolean
  /** A restart (automatic or manual) is in flight. */
  restarting: boolean
  /** Automatic restart attempts already spent on this outage. */
  attempts: number
  onRestart: () => void
  onDismiss: () => void
}

export function BackendDownDialog({ open, restarting, attempts, onRestart, onDismiss }: BackendDownDialogProps) {
  const { t } = useI18n()
  const copy = t.backendDown

  return (
    <Dialog
      onOpenChange={next => {
        if (!next && !restarting) {
          onDismiss()
        }
      }}
      open={open}
    >
      <DialogContent className="max-w-md" data-slot="backend-down-dialog">
        <DialogHeader>
          <DialogTitle>{copy.title}</DialogTitle>
          <DialogDescription>{copy.body}</DialogDescription>
        </DialogHeader>

        {attempts > 0 ? (
          <p className="text-xs text-(--ui-text-tertiary)" data-slot="backend-down-attempts">
            {copy.autoFailed}
          </p>
        ) : null}

        <DialogFooter>
          <Button disabled={restarting} onClick={onDismiss} variant="ghost">
            {copy.dismiss}
          </Button>
          <Button disabled={restarting} onClick={onRestart}>
            {restarting ? copy.restarting : copy.restart}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
