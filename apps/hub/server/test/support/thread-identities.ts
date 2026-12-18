import type { ClaraThread } from '@clara/api-contract'

export type ThreadIdentities = {
  ensureThread: (harnessID: string, threadID: string) => string
  publicIdForThread: (harnessID: string, threadID: string) => string | undefined
  threadForPublicId: (publicID: string) => { harnessID: string; threadID: string } | undefined
  publicThread: (harnessID: string, thread: ClaraThread) => ClaraThread
  /** Register a known harness thread and return its public ID. */
  publicID: (harnessID: string, threadID: string) => string
}

/**
 * A deterministic stand-in for the hub's thread identity table. Fakes use it to
 * hand production code the same public-ID mapping the real metadata store
 * provides without opening a database.
 */
export function createThreadIdentities(): ThreadIdentities {
  const byThread = new Map<string, string>()
  const byPublic = new Map<string, { harnessID: string; threadID: string }>()

  const key = (harnessID: string, threadID: string) => `${harnessID}\u0000${threadID}`

  const ensureThread = (harnessID: string, threadID: string): string => {
    const existing = byThread.get(key(harnessID, threadID))
    if (existing) return existing
    const publicID = `public-${harnessID}-${threadID}`
    byThread.set(key(harnessID, threadID), publicID)
    byPublic.set(publicID, { harnessID, threadID })
    return publicID
  }

  return {
    ensureThread,
    publicIdForThread: (harnessID, threadID) => byThread.get(key(harnessID, threadID)),
    threadForPublicId: (publicID) => byPublic.get(publicID),
    publicThread: (harnessID, thread) => {
      const harnessThreadID = thread.harnessThreadID ?? thread.id
      const publicID =
        (thread as { publicID?: string }).publicID ??
        byThread.get(key(harnessID, harnessThreadID)) ??
        ensureThread(harnessID, harnessThreadID)
      const parentID = thread.parentID
        ? byPublic.has(thread.parentID)
          ? thread.parentID
          : (byThread.get(key(harnessID, thread.parentID)) ??
            ensureThread(harnessID, thread.parentID))
        : undefined
      return {
        ...thread,
        id: publicID,
        harnessThreadID,
        ...(parentID ? { parentID } : {}),
      }
    },
    publicID: ensureThread,
  }
}
