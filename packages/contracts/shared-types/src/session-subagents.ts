type AgentMode = {
  id: string
  mode: string
}

type SessionRef = {
  parentID?: string
  fork?: unknown
  agent?: string
}

/** A child run whose parent and agent are known, or still waiting on a catalog. */
export type SessionDelegation = 'primary' | 'subagent' | 'unknown'

/**
 * Classify a session against its harness agent catalog. A child whose catalog
 * has not loaded is `unknown` rather than assumed primary, so callers that must
 * decide visibility before rendering can wait instead of flashing a row.
 */
export function sessionDelegation(
  session: SessionRef,
  agents: readonly AgentMode[] | undefined
): SessionDelegation {
  if (!session.parentID || session.fork) return 'primary'
  if (!session.agent) return 'primary'
  if (!agents) return 'unknown'
  return agents.some((agent) => agent.id === session.agent && agent.mode === 'subagent')
    ? 'subagent'
    : 'primary'
}

/**
 * A sub-agent session is a child run delegated to a subagent-mode agent. Forks
 * also carry a parent ID, but they are top-level threads and must stay visible.
 * An unknown catalog stays visible here; rendering callers should use
 * `sessionDelegation` when a flash before the catalog resolves is unacceptable.
 */
export function isSubagentSession(
  session: SessionRef,
  agents: readonly AgentMode[] | undefined
): boolean {
  return sessionDelegation(session, agents) === 'subagent'
}

/** Keep only direct sub-agent children, dropping forks and unknown agents. */
export function subagentSessions<T extends SessionRef>(
  sessions: readonly T[],
  agents: readonly AgentMode[] | undefined
): T[] {
  return sessions.filter((session) => isSubagentSession(session, agents))
}

/** Direct sub-agent children that are currently running. */
export function runningSubagents<T extends SessionRef & { id: string }>(
  sessions: readonly T[],
  agents: readonly AgentMode[] | undefined,
  active: Readonly<Record<string, unknown>> | undefined
): T[] {
  return subagentSessions(sessions, agents).filter((session) => Boolean(active?.[session.id]))
}

/** True while any direct sub-agent child of the thread is running. */
export function hasRunningSubagent<T extends SessionRef & { id: string }>(
  sessions: readonly T[],
  agents: readonly AgentMode[] | undefined,
  active: Readonly<Record<string, unknown>> | undefined
): boolean {
  return runningSubagents(sessions, agents, active).length > 0
}
