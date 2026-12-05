type ThreadRef = {
  parentID?: string
  fork?: unknown
}

/**
 * A delegated child thread: any non-fork thread created under another
 * thread. Forks also carry a parent ID, but they are top-level threads and
 * must stay visible. The rule is structural on purpose: a row is never
 * classified from a harness catalog that may be loading, empty, or stale.
 */
export function isSubagentThread(thread: ThreadRef): boolean {
  return Boolean(thread.parentID) && !thread.fork
}

/** Keep only direct child runs, dropping forks and top-level threads. */
export function subagentThreads<T extends ThreadRef>(threads: readonly T[]): T[] {
  return threads.filter((thread) => isSubagentThread(thread))
}

/** Direct child runs that are currently running. */
export function runningSubagents<T extends ThreadRef & { id: string }>(
  threads: readonly T[],
  active: Readonly<Record<string, unknown>> | undefined
): T[] {
  return subagentThreads(threads).filter((thread) => Boolean(active?.[thread.id]))
}

/** True while any direct child run of the thread is running. */
export function hasRunningSubagent<T extends ThreadRef & { id: string }>(
  threads: readonly T[],
  active: Readonly<Record<string, unknown>> | undefined
): boolean {
  return runningSubagents(threads, active).length > 0
}
