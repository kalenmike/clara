import {
  CHAT_PATH,
  isChatPath,
  isThreadPathFor,
  spaceHomePath,
  threadPath,
  threadRouteAt,
} from '@/lib/routes'

/**
 * The thread last open in each Space and the last chat route shown, for this
 * client session only. A reload, a new window, or another client starts empty,
 * so nothing is stored or synced.
 */
const activeThreads = new Map<string, string>()
let lastChatPath: string | null = null

export function rememberActiveThread(spaceID: string, threadID: string): void {
  if (!spaceID || !threadID) return
  activeThreads.set(spaceID, threadID)
  lastChatPath = threadPath(spaceID, threadID)
}

/** Remember the chat route on screen, including a Space start view. */
export function rememberChatRoute(pathname: string): void {
  if (!isChatPath(pathname)) return
  const route = threadRouteAt(pathname)
  if (route) rememberActiveThread(route.spaceID, route.threadID)
  lastChatPath = pathname
}

export function activeThreadIDFor(spaceID: string): string | null {
  return activeThreads.get(spaceID) ?? null
}

/** Clear a Space's thread, or only when it still names the given thread. */
export function forgetActiveThread(spaceID: string, threadID?: string): void {
  if (threadID !== undefined && activeThreads.get(spaceID) !== threadID) return
  const forgotten = threadID ?? activeThreads.get(spaceID)
  activeThreads.delete(spaceID)
  if (forgotten && lastChatPath && isThreadPathFor(lastChatPath, spaceID, forgotten)) {
    lastChatPath = spaceHomePath(spaceID)
  }
}

/** The thread to reopen when entering a Space, or its start view without one. */
export function spaceEntryPath(spaceID: string): string {
  const threadID = activeThreads.get(spaceID)
  if (!threadID) return spaceHomePath(spaceID)
  return threadPath(spaceID, threadID)
}

/** Activating the current Space opens its placeholder; another Space resumes normally. */
export function spaceActivationPath(spaceID: string, currentSpaceID?: string | null): string {
  if (currentSpaceID === spaceID) return spaceHomePath(spaceID)
  return spaceEntryPath(spaceID)
}

/** The last chat route shown this session, or the root chat view before one. */
export function lastChatEntryPath(): string {
  return lastChatPath ?? CHAT_PATH
}

/** Test seam: forget every remembered thread between cases. */
export function resetActiveThreads(): void {
  activeThreads.clear()
  lastChatPath = null
}
