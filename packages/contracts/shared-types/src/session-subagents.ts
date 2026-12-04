type SessionRef = {
  parentID?: string
  fork?: unknown
}

/**
 * A delegated child session: any non-fork session created under another
 * session. Forks also carry a parent ID, but they are top-level threads and
 * must stay visible. The rule is structural on purpose: a row is never
 * classified from a harness catalog that may be loading, empty, or stale.
 */
export function isSubagentSession(session: SessionRef): boolean {
  return Boolean(session.parentID) && !session.fork
}

/** Keep only direct child runs, dropping forks and top-level sessions. */
export function subagentSessions<T extends SessionRef>(sessions: readonly T[]): T[] {
  return sessions.filter((session) => isSubagentSession(session))
}

/** Direct child runs that are currently running. */
export function runningSubagents<T extends SessionRef & { id: string }>(
  sessions: readonly T[],
  active: Readonly<Record<string, unknown>> | undefined
): T[] {
  return subagentSessions(sessions).filter((session) => Boolean(active?.[session.id]))
}

/** True while any direct child run of the thread is running. */
export function hasRunningSubagent<T extends SessionRef & { id: string }>(
  sessions: readonly T[],
  active: Readonly<Record<string, unknown>> | undefined
): boolean {
  return runningSubagents(sessions, active).length > 0
}
