import { spaceHomePath } from '@/lib/routes'

/**
 * The thread last open in each Space for this client session only. A reload, a
 * new window, or another client starts empty, so nothing is stored or synced.
 */
const activeThreads = new Map<string, string>()

export function rememberActiveThread(spaceID: string, threadID: string): void {
  if (!spaceID || !threadID) return
  activeThreads.set(spaceID, threadID)
}

export function activeThreadIDFor(spaceID: string): string | null {
  return activeThreads.get(spaceID) ?? null
}

/** Clear a Space's thread, or only when it still names the given thread. */
export function forgetActiveThread(spaceID: string, threadID?: string): void {
  if (threadID !== undefined && activeThreads.get(spaceID) !== threadID) return
  activeThreads.delete(spaceID)
}

/** The thread to reopen when entering a Space, or its start view without one. */
export function spaceEntryPath(spaceID: string): string {
  const threadID = activeThreads.get(spaceID)
  if (!threadID) return spaceHomePath(spaceID)
  return `${spaceHomePath(spaceID)}/t/${encodeURIComponent(threadID)}`
}

/** Test seam: forget every remembered thread between cases. */
export function resetActiveThreads(): void {
  activeThreads.clear()
}
