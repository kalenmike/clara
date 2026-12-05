import { describe, expect, it } from 'vitest'
import { isSelectableAgent, primaryAgents, subagents, type AgentOption } from './default-agent'

const AGENTS: AgentOption[] = [
  { id: 'build', hidden: false, mode: 'primary' },
  { id: 'plan', hidden: false, mode: 'primary' },
  { id: 'explore', hidden: false, mode: 'subagent' },
  { id: 'legacy', hidden: true, mode: 'primary' },
]

describe('isSelectableAgent', () => {
  it('rejects hidden and subagent agents', () => {
    expect(isSelectableAgent(AGENTS, 'build')).toBe(true)
    expect(isSelectableAgent(AGENTS, 'explore')).toBe(false)
    expect(isSelectableAgent(AGENTS, 'legacy')).toBe(false)
    expect(isSelectableAgent(AGENTS, 'missing')).toBe(false)
  })

  it('trusts the stored choice until the catalog loads', () => {
    expect(isSelectableAgent(undefined, 'build')).toBe(true)
  })
})

describe('agent selection groups', () => {
  it('keeps primary and subagent groups disjoint', () => {
    expect(primaryAgents(AGENTS).map((agent) => agent.id)).toEqual(['build', 'plan'])
    expect(subagents(AGENTS).map((agent) => agent.id)).toEqual(['explore'])
    expect(primaryAgents(undefined)).toEqual([])
    expect(subagents(undefined)).toEqual([])
  })
})
