type AgentMode = {
  id: string
  mode: string
}

type SessionRef = {
  parentID?: string
  fork?: unknown
  agent?: string
}

/**
 * A sub-agent session is a child run delegated to a subagent-mode agent. Forks
 * also carry a parent ID, but they are top-level threads and must stay visible.
 */
export function isSubagentSession(
  session: SessionRef,
  agents: readonly AgentMode[] | undefined
): boolean {
  if (!session.parentID || session.fork) return false
  if (!session.agent) return false
  return Boolean(agents?.some((agent) => agent.id === session.agent && agent.mode === 'subagent'))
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
