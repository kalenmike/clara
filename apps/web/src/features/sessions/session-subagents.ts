import type { ClaraAgent, ClaraSession, ClaraSessionActiveOutput } from '@clara/api-contract'
import { isSubagentSession, sessionDelegation } from '@clara/shared-types'

export {
  hasRunningSubagent,
  isSubagentSession,
  runningSubagents,
  sessionDelegation,
  subagentSessions,
} from '@clara/shared-types'

type AgentCatalog = {
  data: readonly ClaraAgent[] | undefined
  isPending: boolean
}

/**
 * The catalog a session's visibility decision needs. A child with no agent or
 * harness needs no lookup; a pending catalog leaves the decision open; a failed
 * catalog resolves as empty so real child sessions stay visible.
 */
export function sessionAgents(
  session: ClaraSession,
  catalog: AgentCatalog | undefined
): readonly ClaraAgent[] | undefined {
  if (!session.parentID || session.fork || !session.agent || !session.harnessID) return []
  if (!catalog || catalog.isPending) return undefined
  return catalog.data ?? []
}

/**
 * Split sessions into the rows a mailbox may render and a pending flag for
 * children whose harness catalog has not resolved. An undecided child is left
 * out until the catalog says whether it is a delegated run, so a sub-agent row
 * can never render first and vanish later.
 */
export function sessionRows(
  sessions: readonly ClaraSession[],
  agentsFor: (session: ClaraSession) => readonly ClaraAgent[] | undefined
): { primary: ClaraSession[]; pending: boolean } {
  const primary: ClaraSession[] = []
  let pending = false
  for (const session of sessions) {
    const delegation = sessionDelegation(session, agentsFor(session))
    if (delegation === 'unknown') {
      pending = true
      continue
    }
    if (delegation === 'primary') primary.push(session)
  }
  return { primary, pending }
}

/**
 * Whether the mailbox replaces the whole list with placeholders. Pending
 * lookups only block the list before any session has passed the gate; once a
 * row is known, it keeps rendering while newer children and their mailbox
 * signals settle.
 */
export function sessionListPending({
  sessionsLoading,
  rowCount,
  delegationPending,
  mailboxPending,
}: {
  sessionsLoading: boolean
  rowCount: number
  delegationPending: boolean
  mailboxPending: boolean
}): boolean {
  return sessionsLoading || (rowCount === 0 && (delegationPending || mailboxPending))
}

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
