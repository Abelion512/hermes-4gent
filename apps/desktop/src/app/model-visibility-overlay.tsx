import { useStore } from '@nanostores/react'
import { useEffect } from 'react'

import { ModelVisibilityDialog, ownerModelOptionsRequest } from '@/components/model-visibility-dialog'
import type { HermesGateway } from '@/hermes'
import { modelOptionsQueryKey, requestModelOptions } from '@/lib/model-options'
import { queryClient } from '@/lib/query-client'
import { $modelVisibilityOpen, setModelVisibilityOpen } from '@/store/model-visibility'
import { $activeSessionId, $gatewayState } from '@/store/session'

interface ModelVisibilityOverlayProps {
  gateway?: HermesGateway
  onOpenProviders: () => void
  ownerConnectionId?: string
  profile: string
}

/** How long the gateway gets on its own before the catalog is warmed. */
const PREFETCH_DELAY_MS = 3000

export function ModelVisibilityOverlay({
  gateway,
  onOpenProviders,
  ownerConnectionId,
  profile
}: ModelVisibilityOverlayProps) {
  const activeSessionId = useStore($activeSessionId)
  const gatewayOpen = useStore($gatewayState) === 'open'
  const open = useStore($modelVisibilityOpen)

  // The dialog's own query is the reader; this only fills its cache, so the
  // popup opens on the catalog instead of a spinner (the first `model.options`
  // call is the slow part, not the render). Deferred so it never competes with
  // the boot traffic that the gateway is already answering.
  useEffect(() => {
    if (!gatewayOpen) {
      return
    }

    const timer = window.setTimeout(() => {
      void queryClient.prefetchQuery({
        queryFn: () =>
          requestModelOptions({
            gateway,
            profile,
            request: ownerModelOptionsRequest(gateway, activeSessionId),
            sessionId: activeSessionId
          }),
        queryKey: modelOptionsQueryKey(profile, activeSessionId, ownerConnectionId)
      })
    }, PREFETCH_DELAY_MS)

    return () => window.clearTimeout(timer)
  }, [activeSessionId, gateway, gatewayOpen, ownerConnectionId, profile])

  if (!gatewayOpen) {
    return null
  }

  return (
    <ModelVisibilityDialog
      gw={gateway}
      onOpenChange={setModelVisibilityOpen}
      onOpenProviders={onOpenProviders}
      open={open}
      ownerConnectionId={ownerConnectionId}
      profile={profile}
      sessionId={activeSessionId}
    />
  )
}
