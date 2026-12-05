import type { ClaraThread } from '@clara/api-contract'

/**
 * A thread is unread when its newest completed turn has not been viewed.
 * The harness records the idle transition timestamp and advances `viewed` when a
 * client reports that it saw that transition.
 */
export function isThreadUnread(thread: Pick<ClaraThread, 'time'>): boolean {
  const { idle, viewed, unread } = thread.time
  if (unread !== undefined) return true
  return idle !== undefined && (viewed === undefined || idle > viewed)
}
