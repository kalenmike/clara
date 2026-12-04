import type { ClaraAgent, ClaraSession, ClaraSessionActiveOutput } from '@clara/api-contract'
import { isSubagentSession } from '@clara/shared-types'

export {
  hasRunningSubagent,
  isSubagentSession,
  runningSubagents,
  subagentSessions,
} from '@clara/shared-types'

/**
 * Parent sessions with a delegated child run still active. Sub-agent rows stay
 * out of the mailbox, so the parent keeps its Inbox mark and only adds the
 * live pulse.
 */
export function runningSubagentParentIDs(
  sessions: readonly ClaraSession[],
  agentsFor: (session: ClaraSession) => readonly ClaraAgent[] | undefined,
  active: ClaraSessionActiveOutput | undefined
): Set<string> {
  const parents = new Set<string>()
  if (!active) return parents
  for (const session of sessions) {
    if (!session.parentID || !active[session.id]) continue
    if (isSubagentSession(session, agentsFor(session))) parents.add(session.parentID)
  }
  return parents
}
