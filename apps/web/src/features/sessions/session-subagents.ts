import type { ClaraSession, ClaraSessionActiveOutput } from '@clara/api-contract'
import { isSubagentSession } from '@clara/shared-types'

export {
  hasRunningSubagent,
  isSubagentSession,
  runningSubagents,
  subagentSessions,
} from '@clara/shared-types'

/**
 * Split sessions into the rows a mailbox may render. A non-fork child is a
 * delegated run and stays in its thread's Sub-agents dock; roots and forks are
 * the only rows the sidebar admits. The decision is structural, so it never
 * waits on a harness catalog or flips when one fails.
 */
export function sessionRows(sessions: readonly ClaraSession[]): ClaraSession[] {
  return sessions.filter((session) => !isSubagentSession(session))
}

export type SessionListState = 'loading' | 'checking' | 'ready'

/**
 * What the mailbox should show while rows settle. Only the first page of the
 * session list replaces the list with placeholders; an item waiting on its own
 * mailbox signals keeps the other rows visible. When every row is still
 * settling, the list shows a compact checking state instead of a skeleton.
 */
export function sessionListState({
  sessionsLoading,
  rowCount,
  totalCount,
  mailboxPending,
}: {
  sessionsLoading: boolean
  rowCount: number
  totalCount: number
  mailboxPending: boolean
}): SessionListState {
  if (sessionsLoading) return 'loading'
  if (rowCount === 0 && totalCount > 0 && mailboxPending) return 'checking'
  return 'ready'
}

/**
 * Parent sessions with a delegated child run still active. Sub-agent rows stay
 * out of the mailbox, so the parent keeps its Inbox mark and only adds the
 * live pulse.
 */
export function runningSubagentParentIDs(
  sessions: readonly ClaraSession[],
  active: ClaraSessionActiveOutput | undefined
): Set<string> {
  const parents = new Set<string>()
  if (!active) return parents
  for (const session of sessions) {
    if (!session.parentID || session.fork || !active[session.id]) continue
    parents.add(session.parentID)
  }
  return parents
}
