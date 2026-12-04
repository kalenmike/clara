import { describe, expect, it } from 'vitest'
import type { ClaraAgent, ClaraSession, ClaraSessionActiveOutput } from '@clara/api-contract'
import {
  hasRunningSubagent,
  isSubagentSession,
  runningSubagentParentIDs,
  runningSubagents,
  subagentSessions,
} from './session-subagents'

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

describe('runningSubagents', () => {
  const running: ClaraSessionActiveOutput[string] = { type: 'running' }

  it('keeps only running delegated children', () => {
    const idle = session('idle', { parentID: 'parent', agent: 'explore' })
    const active = session('active', { parentID: 'parent', agent: 'explore' })
    const fork = session('fork', {
      parentID: 'parent',
      agent: 'explore',
      fork: { sessionID: 'parent', boundary: { type: 'through', messageID: 'm2' } },
    })
    const primary = session('primary', { parentID: 'parent', agent: 'build' })

    expect(
      runningSubagents([idle, active, fork, primary], AGENTS, {
        active: running,
        fork: running,
        primary: running,
      }).map((item) => item.id)
    ).toEqual(['active'])
  })

  it('ignores unknown agents and a missing active map', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })

    expect(runningSubagents([child], undefined, { child: running })).toEqual([])
    expect(runningSubagents([child], AGENTS, undefined)).toEqual([])
  })
})

describe('hasRunningSubagent', () => {
  const running: ClaraSessionActiveOutput[string] = { type: 'running' }

  it('reports a running delegated child', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })

    expect(hasRunningSubagent([child], AGENTS, { child: running })).toBe(true)
  })

  it('ignores idle, fork, and primary-agent children', () => {
    const idle = session('idle', { parentID: 'parent', agent: 'explore' })
    const fork = session('fork', {
      parentID: 'parent',
      agent: 'explore',
      fork: { sessionID: 'parent', boundary: { type: 'through', messageID: 'm2' } },
    })
    const primary = session('primary', { parentID: 'parent', agent: 'build' })

    expect(
      hasRunningSubagent([idle, fork, primary], AGENTS, { fork: running, primary: running })
    ).toBe(false)
  })

  it('ignores unknown agents and a missing active map', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })

    expect(hasRunningSubagent([child], undefined, { child: running })).toBe(false)
    expect(hasRunningSubagent([child], AGENTS, undefined)).toBe(false)
  })
})

describe('runningSubagentParentIDs', () => {
  const running: ClaraSessionActiveOutput[string] = { type: 'running' }

  it('adds the parent of a running delegated child', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })
    const root = session('root', { agent: 'explore' })

    expect([...runningSubagentParentIDs([child, root], () => AGENTS, { child: running })]).toEqual([
      'parent',
    ])
  })

  it('ignores idle, forked, primary-agent, and unknown-agent children', () => {
    const idle = session('idle', { parentID: 'parent', agent: 'explore' })
    const fork = session('fork', {
      parentID: 'parent',
      agent: 'explore',
      fork: { sessionID: 'parent', boundary: { type: 'through', messageID: 'm2' } },
    })
    const primary = session('primary', { parentID: 'parent', agent: 'build' })

    expect(
      runningSubagentParentIDs([idle, fork, primary], () => AGENTS, {
        fork: running,
        primary: running,
      })
    ).toEqual(new Set())
    expect(
      runningSubagentParentIDs(
        [session('unknown', { parentID: 'parent', agent: 'explore' })],
        () => undefined,
        {
          unknown: running,
        }
      )
    ).toEqual(new Set())
  })

  it('returns no parents without an active map', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })

    expect(runningSubagentParentIDs([child], () => AGENTS, undefined)).toEqual(new Set())
  })
})
