import type { ClaraAgent } from '@clara/api-contract'

export type DefaultAgentSettings = {
  mode: 'last' | 'fixed'
  /** Agent ID used when the mode is fixed. */
  agent: string | null
}

/** Kept only to migrate the old per-harness default agent preference. */
export const AGENT_DEFAULT_KEY = 'clara.defaultAgent'

export type AgentOption = Pick<ClaraAgent, 'id' | 'hidden' | 'mode'>

/** Hidden and subagent agents cannot be a thread's primary agent. */
export function isPrimaryAgent(agent: AgentOption): boolean {
  return !agent.hidden && agent.mode !== 'subagent'
}

/** A visible subagent runs only through the harness's delegation tool. */
export function isSubagentAgent(agent: AgentOption): boolean {
  return !agent.hidden && agent.mode === 'subagent'
}

export function primaryAgents<T extends AgentOption>(agents: readonly T[] | undefined): T[] {
  return (agents ?? []).filter(isPrimaryAgent)
}

export function subagents<T extends AgentOption>(agents: readonly T[] | undefined): T[] {
  return (agents ?? []).filter(isSubagentAgent)
}

/** Hidden and subagent agents cannot be a new thread's primary agent. */
export function isSelectableAgent(
  agents: readonly AgentOption[] | undefined,
  agent: string
): boolean {
  if (!agents) return true
  return agents.some((item) => item.id === agent && isPrimaryAgent(item))
}
