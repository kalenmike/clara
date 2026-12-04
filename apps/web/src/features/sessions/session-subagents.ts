import type { ClaraAgent, ClaraSession, ClaraSessionActiveOutput } from '@clara/api-contract'

type AgentMode = Pick<ClaraAgent, 'id' | 'mode'>

/**
 * A sub-agent session is a child run delegated to a subagent-mode agent. Forks
 * also carry a parent ID, but they are top-level threads and must stay visible.
 */
export function isSubagentSession(
  session: Pick<ClaraSession, 'parentID' | 'fork' | 'agent'>,
  agents: readonly AgentMode[] | undefined
): boolean {
  if (!session.parentID || session.fork) return false
  if (!session.agent) return false
  return Boolean(agents?.some((agent) => agent.id === session.agent && agent.mode === 'subagent'))
}

/** Keep only direct sub-agent children, dropping forks and unknown agents. */
export function subagentSessions(
  sessions: readonly ClaraSession[],
  agents: readonly AgentMode[] | undefined
): ClaraSession[] {
  return sessions.filter((session) => isSubagentSession(session, agents))
}

/** True while any direct sub-agent child of the thread is running. */
export function hasRunningSubagent(
  sessions: readonly ClaraSession[],
  agents: readonly AgentMode[] | undefined,
  active: ClaraSessionActiveOutput | undefined
): boolean {
  return subagentSessions(sessions, agents).some((session) => Boolean(active?.[session.id]))
}
