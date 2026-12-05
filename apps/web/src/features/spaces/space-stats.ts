import type { ClaraThread, ClaraThreadsHarnessStatus } from '@clara/api-contract'

/**
 * Enough to count every thread in normal projects while keeping a single
 * request bounded. Counts at or above the cap are shown with a `+`.
 */
export const SPACE_STATS_LIMIT = 1000

export type SpaceStats = {
  active: number
  archived: number
  total: number
  truncated: boolean
  /** Per-harness answers behind a fan-out project list. */
  harnesses: ReadonlyArray<ClaraThreadsHarnessStatus>
  /** True when at least one linked harness failed or was offline. */
  partial: boolean
}

export function summarizeSpaceThreads(
  threads: ReadonlyArray<Pick<ClaraThread, 'time'>>,
  harnesses: ReadonlyArray<ClaraThreadsHarnessStatus> = [],
  limit = SPACE_STATS_LIMIT
): SpaceStats {
  let archived = 0
  for (const thread of threads) {
    if (thread.time.archived != null) archived += 1
  }
  return {
    active: threads.length - archived,
    archived,
    total: threads.length,
    truncated: threads.length >= limit,
    harnesses,
    partial: harnesses.some((harness) => !harness.ok),
  }
}

/** A compact tooltip naming the harnesses that kept the counts partial. */
export function describePartialHarnesses(
  harnesses: ReadonlyArray<ClaraThreadsHarnessStatus>
): string | undefined {
  const incomplete = harnesses.filter((harness) => !harness.ok)
  if (incomplete.length === 0) return undefined
  const names = incomplete.map(
    (harness) => `${harness.label} (${harness.online ? 'failed' : 'offline'})`
  )
  return `Counts exclude ${names.join(', ')}`
}
