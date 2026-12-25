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

const SNOOZE_REFETCH_MS = 60_000

/**
 * The hub announces an ended snooze on the harness event stream, which only
 * exists while that harness is online. Re-read the list slowly while it holds
 * a snoozed thread, so one on an offline harness also returns on screen.
 */
export function snoozeRefetchInterval(threads: readonly ClaraThread[] | undefined): number | false {
  return threads?.some(isSnoozedThread) ? SNOOZE_REFETCH_MS : false
}

const HOUR_MS = 60 * 60_000

/** Name a snooze length in its largest whole unit, such as "4 hours". */
export function snoozeDurationLabel(durationMs: number): string {
  if (durationMs < HOUR_MS) return count(durationMs / 60_000, 'minute')
  if (durationMs < 24 * HOUR_MS) return count(durationMs / HOUR_MS, 'hour')
  const days = durationMs / (24 * HOUR_MS)
  return days % 7 === 0 ? count(days / 7, 'week') : count(days, 'day')
}

function count(value: number, unit: string): string {
  return `${value} ${unit}${value === 1 ? '' : 's'}`
}
