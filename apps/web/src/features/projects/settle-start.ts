import type { ClaraThread } from '@clara/api-contract'
import { setStartFallback } from '@/features/projects/start-fallback-store'
import { readStartFallback, saveLastLocation, saveLastProject } from '@/lib/storage'

/** Accept where a fallback draft opened, which makes it the last-used project. */
export function settleStart(
  thread: Pick<ClaraThread, 'id' | 'spaceID' | 'projectID'>,
  locationID?: string
): void {
  if (readStartFallback(thread.id) === null) return
  setStartFallback(thread.id, null)
  if (!thread.spaceID || !thread.projectID) return
  saveLastProject(thread.spaceID, thread.projectID)
  if (locationID) saveLastLocation(thread.projectID, locationID)
}
