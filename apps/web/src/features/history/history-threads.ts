import type { ClaraHistoryThread, ClaraThread } from '@clara/api-contract'

/**
 * Build a minimal thread identity for opening saved work while its adapter is
 * offline or removed. The normal thread detail route already returns this shape
 * when it can; this remains the fallback for older hubs and direct links.
 */
export function threadFromHistory(entry: ClaraHistoryThread, directory?: string): ClaraThread {
  const resolvedDirectory = directory ?? entry.directory ?? ''
  const title = entry.title?.trim()
  return {
    id: entry.threadID,
    ...(entry.spaceID ? { spaceID: entry.spaceID } : {}),
    ...(entry.projectID ? { projectID: entry.projectID } : {}),
    ...(entry.harnessID ? { harnessID: entry.harnessID } : {}),
    ...(entry.harnessThreadID ? { harnessThreadID: entry.harnessThreadID } : {}),
    ...(title ? { title } : {}),
    harnessProjectID: entry.harnessProjectID ?? entry.projectID ?? 'global',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: entry.createdAt, updated: entry.updatedAt },
    location: { directory: resolvedDirectory },
    saved: true,
    history: {
      source: 'log',
      status: entry.status,
      ...(entry.lastCaptureAt !== undefined ? { lastCaptureAt: entry.lastCaptureAt } : {}),
      ...(entry.lastError ? { lastError: entry.lastError } : {}),
      ...(entry.gap ? { gap: entry.gap } : {}),
    },
  }
}
