import type { ClaraThreadMode, ClaraThreadModeOption } from '@clara/api-contract'

/** The primary agent OpenCode uses for its native plan mode. */
export const PLAN_AGENT = 'plan'
/** The primary agent OpenCode uses for ordinary write work. */
export const ACT_AGENT = 'build'

export type ModeAgent = {
  id: string
  name: string
  description?: string
  mode?: 'subagent' | 'primary' | 'all'
  hidden?: boolean
}

/** Only primary, visible agents can be a thread mode. */
export function modeAgents(agents: readonly ModeAgent[]): ModeAgent[] {
  return agents.filter((agent) => agent.mode !== 'subagent' && !agent.hidden)
}

export function planAvailableFor(agents: readonly ModeAgent[]): boolean {
  return modeAgents(agents).some((agent) => agent.id === PLAN_AGENT)
}

/** The modal's selectable modes. Build stays named Build, but is marked as Act. */
export function modeOptionsFor(agents: readonly ModeAgent[]): ClaraThreadModeOption[] {
  const primary = modeAgents(agents)
  const ordered = [
    ...primary.filter((agent) => agent.id === PLAN_AGENT),
    ...primary.filter((agent) => agent.id === ACT_AGENT),
    ...primary.filter((agent) => agent.id !== PLAN_AGENT && agent.id !== ACT_AGENT),
  ]
  return ordered.map((agent) => ({
    id: agent.id,
    label: agent.id === ACT_AGENT ? `${agent.name} (Act)` : agent.name,
    ...(agent.description ? { description: agent.description } : {}),
    kind: agent.id === PLAN_AGENT ? 'plan' : agent.id === ACT_AGENT ? 'act' : 'custom',
  }))
}

export function threadModeFor(
  agent: string | undefined,
  planAvailable: boolean,
  agents: readonly ModeAgent[] = []
): ClaraThreadMode {
  if (agent === PLAN_AGENT && planAvailable) {
    return { kind: 'plan', label: 'Plan', optionID: PLAN_AGENT, planAvailable }
  }
  if (!agent || agent === ACT_AGENT) {
    return {
      kind: 'act',
      label: 'Act',
      optionID: ACT_AGENT,
      planAvailable,
    }
  }
  const known = agents.find((item) => item.id === agent)
  return {
    kind: 'custom',
    label: known?.name ?? agent,
    optionID: agent,
    planAvailable,
  }
}

/**
 * Resolve a requested Clara mode to an OpenCode agent. A missing mode lets the
 * harness choose. When Plan is requested without a plan agent, or a custom
 * mode disappeared, the safe fallback is Act.
 */
export function agentForMode(
  input: { mode?: 'plan' | 'act'; optionID?: string },
  agents: readonly ModeAgent[]
): string | undefined {
  if (input.optionID) {
    const option = modeOptionsFor(agents).find((item) => item.id === input.optionID)
    if (option) return option.id
    return planAvailableFor(agents) ? PLAN_AGENT : ACT_AGENT
  }
  if (input.mode === 'plan') {
    return planAvailableFor(agents) ? PLAN_AGENT : ACT_AGENT
  }
  if (input.mode === 'act') return ACT_AGENT
  return undefined
}
