import { useEffect } from 'react'
import { useNavigate } from 'react-router'
import { toast } from '@clara/ui/components/sonner'
import type { HarnessOfflineIssue } from './harness-banner-state.ts'

export const HARNESS_OFFLINE_TOAST_ID = 'harness-offline'
export const HARNESS_PANEL_PATH = '/hub#devices'

export type HarnessOfflineToastApi = {
  error(
    message: string,
    options: {
      id: string
      description: string
      action: { label: string; onClick: () => void }
    }
  ): unknown
  dismiss(id: string): unknown
}

/**
 * One session-scoped controller for the Space offline notice. A diagnosis is
 * announced once even when navigation, reconnect, or a refetch remounts the
 * banner; a different diagnosis replaces the active toast in place.
 */
export function createHarnessOfflineToast(toastApi: HarnessOfflineToastApi) {
  const announced = new Set<string>()
  let active: string | null = null

  return {
    sync(
      spaceID: string | undefined,
      offline: HarnessOfflineIssue | undefined,
      navigate: (path: string) => void
    ) {
      const issue = spaceID && offline ? `${spaceID}\u0000${offline.key}` : null
      if (active === issue) return
      active = issue
      if (!issue || !offline) {
        toastApi.dismiss(HARNESS_OFFLINE_TOAST_ID)
        return
      }
      if (announced.has(issue)) {
        toastApi.dismiss(HARNESS_OFFLINE_TOAST_ID)
        return
      }

      announced.add(issue)
      toastApi.error('Harness unavailable', {
        id: HARNESS_OFFLINE_TOAST_ID,
        description: `${offline.detail} Manage adapters in the hub panel.`,
        action: {
          label: 'Open panel',
          onClick: () => {
            toastApi.dismiss(HARNESS_OFFLINE_TOAST_ID)
            navigate(HARNESS_PANEL_PATH)
          },
        },
      })
    },
  }
}

const offlineToast = createHarnessOfflineToast(toast)

export function useHarnessOfflineToast(
  spaceID: string | undefined,
  offline: HarnessOfflineIssue | undefined
) {
  const navigate = useNavigate()
  useEffect(() => {
    offlineToast.sync(spaceID, offline, navigate)
  }, [navigate, offline, spaceID])
}
