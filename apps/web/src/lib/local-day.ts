/** Start of the local calendar day that contains `timestamp`. */
export function startOfLocalDay(timestamp: number): number {
  const date = new Date(timestamp)
  date.setHours(0, 0, 0, 0)
  return date.getTime()
}

/** Delay from `timestamp` until the next local midnight, across DST changes. */
export function msUntilNextLocalDay(timestamp: number): number {
  const next = new Date(timestamp)
  next.setHours(24, 0, 0, 0)
  return Math.max(1, next.getTime() - timestamp)
}
