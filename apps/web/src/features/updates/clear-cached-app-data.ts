import { toast } from '@clara/ui/components/sonner'
import { clearCachedAppData, reloadPage } from '@/features/pwa/update-store'

/** How long the result toast stays up before the reload replaces the page. */
export const CLEAR_CACHE_RELOAD_DELAY_MS = 1_500

let pending: Promise<void> | null = null

function wait(ms: number) {
  return new Promise<void>((resolve) => globalThis.setTimeout(resolve, ms))
}

async function clearAndReload(): Promise<void> {
  const toastID = toast.loading('Clearing cached app data…')
  const cleared = await clearCachedAppData()

  if (cleared) {
    toast.success('Cached app data cleared', {
      id: toastID,
      description: 'Reloading Clara to download the current build.',
    })
  } else {
    toast.error('Could not clear cached app data', {
      id: toastID,
      description: 'Reloading Clara anyway.',
    })
  }

  // A toast does not survive navigation. Hold the result briefly so the user
  // sees what happened before the reload replaces the page.
  await wait(CLEAR_CACHE_RELOAD_DELAY_MS)
  reloadPage()
}

/**
 * Clears the PWA's worker and caches with progress and result toasts. Repeated
 * calls while the first is running share it, so a double click cannot clear and
 * reload twice.
 */
export function clearCachedAppDataWithFeedback(): Promise<void> {
  if (pending) return pending
  pending = clearAndReload().finally(() => {
    pending = null
  })
  return pending
}
