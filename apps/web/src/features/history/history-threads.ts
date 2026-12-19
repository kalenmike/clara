import type { ClaraHistoryThread, ClaraThread } from '@clara/api-contract'

const HISTORY_STATUS_LABELS: Record<ClaraHistoryThread['status'], string> = {
  pending: 'Importing',
  ready: 'Saved',
  incomplete: 'Incomplete',
}

/** A readable title for a saved history row, even before a title is known. */
export function historyThreadTitle(thread: Pick<ClaraHistoryThread, 'title'>): string {
  const title = thread.title?.trim()
  return title ? title : 'Untitled thread'
}

export function historyThreadStatusLabel(status: ClaraHistoryThread['status']): string {
  return HISTORY_STATUS_LABELS[status]
}

/**
 * Resolve the normal chat route for a saved thread. Hub history can outlive a
 * Space association, so prefer the recorded Space, then the active fallback
 * Space, and finally the root start view instead of building an invalid route.
 */
export function historyThreadPath(
  thread: Pick<ClaraHistoryThread, 'threadID' | 'spaceID'>,
  fallbackSpaceID?: string | null
): string {
  const spaceID = thread.spaceID?.trim() || fallbackSpaceID?.trim()
  if (!spaceID) return '/'
  return `/s/${encodeURIComponent(spaceID)}/t/${encodeURIComponent(thread.threadID)}`
}

/** A minimal thread identity for opening a saved transcript while its adapter is offline. */
export function threadFromHistory(entry: ClaraHistoryThread, directory?: string): ClaraThread {
  return {
    id: entry.threadID,
    ...(entry.spaceID ? { spaceID: entry.spaceID } : {}),
    ...(entry.projectID ? { projectID: entry.projectID } : {}),
    ...(entry.title ? { title: entry.title } : {}),
    harnessProjectID: entry.projectID ?? 'global',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: entry.createdAt, updated: entry.updatedAt },
    location: { directory: directory ?? '' },
  }
}
