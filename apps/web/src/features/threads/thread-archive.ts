import type { ClaraThread } from '@clara/api-contract'

/** A thread is archived only when the server says so; titles never decide it. */
export function isArchivedThread(thread: ClaraThread): boolean {
  return thread.time.archived != null
}
