import { describe, expect, it } from 'vitest'
import { agentForMode, modeOptionsFor, planAvailableFor, threadModeFor } from '../src/mode.ts'

const AGENTS = [
  { id: 'plan', name: 'Plan', mode: 'primary' as const },
  { id: 'build', name: 'Build', mode: 'primary' as const },
  { id: 'reviewer', name: 'Reviewer', mode: 'primary' as const },
  { id: 'explore', name: 'Explore', mode: 'subagent' as const },
]

describe('OpenCode thread modes', () => {
  it('marks Build as the Act option and hides subagents', () => {
    expect(modeOptionsFor(AGENTS)).toEqual([
      { id: 'plan', label: 'Plan', kind: 'plan' },
      { id: 'build', label: 'Build (Act)', kind: 'act' },
      { id: 'reviewer', label: 'Reviewer', kind: 'custom' },
    ])
  })

  it('maps the selected agent to a Clara mode', () => {
    expect(threadModeFor('plan', true, AGENTS).kind).toBe('plan')
    expect(threadModeFor('build', true, AGENTS).kind).toBe('act')
    expect(threadModeFor('reviewer', true, AGENTS)).toMatchObject({
      kind: 'custom',
      label: 'Reviewer',
    })
  })

  it('forces Act when the plan agent is missing', () => {
    expect(planAvailableFor(AGENTS.filter((agent) => agent.id !== 'plan'))).toBe(false)
    expect(agentForMode({ mode: 'plan' }, [])).toBe('build')
  })

  it('falls back to Plan for an unavailable custom mode, then Act', () => {
    expect(agentForMode({ optionID: 'missing' }, AGENTS)).toBe('plan')
    expect(agentForMode({ optionID: 'missing' }, [])).toBe('build')
  })
})
