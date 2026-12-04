import { describe, expect, it } from 'vitest'
import type { ClaraAgent, ClaraSession } from '@clara/api-contract'
import { isSubagentSession, subagentSessions } from './session-subagents'

const AGENTS = [
  { id: 'build', mode: 'primary' },
  { id: 'explore', mode: 'subagent' },
] as ClaraAgent[]

function session(
  id: string,
  input: Partial<Pick<ClaraSession, 'parentID' | 'fork' | 'agent'>> = {}
): ClaraSession {
  return {
    id,
    ...input,
  } as ClaraSession
}

describe('isSubagentSession', () => {
  it('accepts a child session run by a subagent', () => {
    expect(
      isSubagentSession(session('child', { parentID: 'parent', agent: 'explore' }), AGENTS)
    ).toBe(true)
  })

  it('rejects top-level sessions', () => {
    expect(isSubagentSession(session('root', { agent: 'explore' }), AGENTS)).toBe(false)
  })

  it('keeps forks even when they were created from a subagent', () => {
    expect(
      isSubagentSession(
        session('fork', {
          parentID: 'parent',
          agent: 'explore',
          fork: { sessionID: 'parent', boundary: { type: 'before', messageID: 'm1' } },
        }),
        AGENTS
      )
    ).toBe(false)
  })

  it('keeps child sessions run by a primary agent', () => {
    expect(
      isSubagentSession(session('child', { parentID: 'parent', agent: 'build' }), AGENTS)
    ).toBe(false)
  })

  it('keeps unknown children until the agent catalog identifies them', () => {
    expect(
      isSubagentSession(session('child', { parentID: 'parent', agent: 'explore' }), undefined)
    ).toBe(false)
    expect(isSubagentSession(session('child', { parentID: 'parent' }), AGENTS)).toBe(false)
  })
})

describe('subagentSessions', () => {
  it('filters a child list to delegated runs', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })
    const fork = session('fork', {
      parentID: 'parent',
      agent: 'explore',
      fork: { sessionID: 'parent', boundary: { type: 'through', messageID: 'm2' } },
    })
    const primary = session('primary', { parentID: 'parent', agent: 'build' })

    expect(subagentSessions([child, fork, primary], AGENTS).map((item) => item.id)).toEqual([
      'child',
    ])
  })
})
