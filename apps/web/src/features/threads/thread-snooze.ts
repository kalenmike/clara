import type { ClaraThread, ClaraThreadMetadata } from '@clara/api-contract'

const SNOOZE_KEY = 'snoozed'

/** A thread is snoozed only when the server metadata says so. */
export function isSnoozedThread(thread: ClaraThread): boolean {
  return thread.metadata?.[SNOOZE_KEY] === true
}

/** Mark a thread snoozed without dropping metadata written by other clients. */
export function snoozeMetadata(metadata: ClaraThreadMetadata | undefined): ClaraThreadMetadata {
  return { ...(metadata ?? {}), [SNOOZE_KEY]: true }
}

/**
 * Remove the snooze marker. The server replaces thread metadata wholesale, so
 * returning the remaining keys deletes the snoozed entry without touching
 * metadata written by other clients.
 */
export function unsnoozeMetadata(metadata: ClaraThreadMetadata | undefined): ClaraThreadMetadata {
  const next: ClaraThreadMetadata = { ...(metadata ?? {}) }
  delete next[SNOOZE_KEY]
  return next
}
