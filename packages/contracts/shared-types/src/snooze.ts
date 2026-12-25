const MINUTE_MS = 60_000
const HOUR_MS = 60 * MINUTE_MS
const DAY_MS = 24 * HOUR_MS

/** Every snooze length the hub accepts, shortest first. */
export const SNOOZE_DURATIONS_MS = [
  30 * MINUTE_MS,
  HOUR_MS,
  4 * HOUR_MS,
  DAY_MS,
  3 * DAY_MS,
  7 * DAY_MS,
] as const

export const DEFAULT_SNOOZE_DURATION_MS = DAY_MS

export function isSnoozeDurationMs(value: unknown): value is number {
  return (SNOOZE_DURATIONS_MS as readonly unknown[]).includes(value)
}
