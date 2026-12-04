import { describe, expect, it } from 'vitest'
import type { ClaraSession, ClaraSessionActiveOutput } from '@clara/api-contract'
import {
  hasRunningSubagent,
  isSubagentSession,
  runningSubagentParentIDs,
  runningSubagents,
  sessionListState,
  sessionRows,
  subagentSessions,
} from './session-subagents'

function session(
  id: string,
  input: Partial<Pick<ClaraSession, 'parentID' | 'fork' | 'agent' | 'harnessID'>> = {}
): ClaraSession {
  return {
    id,
    ...input,
  } as ClaraSession
}

const running: ClaraSessionActiveOutput[string] = { type: 'running' }

describe('isSubagentSession', () => {
  it('accepts any non-fork child session', () => {
    expect(isSubagentSession(session('child', { parentID: 'parent' }))).toBe(true)
    expect(
      isSubagentSession(session('child', { parentID: 'parent', agent: 'explore', harnessID: 'h1' }))
    ).toBe(true)
  })

  it('rejects top-level sessions', () => {
    expect(isSubagentSession(session('root', { agent: 'explore' }))).toBe(false)
  })

  it('keeps forks even when they were created from a subagent', () => {
    expect(
      isSubagentSession(
        session('fork', {
          parentID: 'parent',
          agent: 'explore',
          fork: { sessionID: 'parent', boundary: { type: 'before', messageID: 'm1' } },
        })
      )
    ).toBe(false)
  })

  it('reads the session shape, never a harness catalog', () => {
    expect(isSubagentSession(session('child', { parentID: 'parent' }))).toBe(true)
    expect(isSubagentSession(session('child', { parentID: 'parent', agent: 'build' }))).toBe(true)
    expect(isSubagentSession(session('child', { parentID: 'parent', harnessID: 'h1' }))).toBe(true)
  })
})

describe('sessionRows', () => {
  it('admits roots and forks and drops every child run', () => {
    const rows = sessionRows([
      session('root', { agent: 'build' }),
      session('fork', {
        parentID: 'parent',
        agent: 'explore',
        fork: { sessionID: 'parent', boundary: { type: 'through', messageID: 'm2' } },
      }),
      session('child', { parentID: 'parent', agent: 'explore', harnessID: 'h1' }),
      session('agentless', { parentID: 'parent' }),
    ])

    expect(rows.map((item) => item.id)).toEqual(['root', 'fork'])
  })
})

describe('sessionListState', () => {
  it('shows placeholders only while the first page loads', () => {
    expect(
      sessionListState({
        sessionsLoading: true,
        rowCount: 0,
        totalCount: 0,
        mailboxPending: false,
      })
    ).toBe('loading')
  })

  it('shows a compact checking state when every row still settles', () => {
    expect(
      sessionListState({
        sessionsLoading: false,
        rowCount: 0,
        totalCount: 2,
        mailboxPending: true,
      })
    ).toBe('checking')
  })

  it('keeps rendering as soon as one row is approved', () => {
    expect(
      sessionListState({
        sessionsLoading: false,
        rowCount: 1,
        totalCount: 3,
        mailboxPending: true,
      })
    ).toBe('ready')
  })

  it('is ready for an empty or fully filtered list', () => {
    expect(
      sessionListState({
        sessionsLoading: false,
        rowCount: 0,
        totalCount: 0,
        mailboxPending: false,
      })
    ).toBe('ready')
    expect(
      sessionListState({
        sessionsLoading: false,
        rowCount: 0,
        totalCount: 2,
        mailboxPending: false,
      })
    ).toBe('ready')
  })
})

describe('subagentSessions', () => {
  it('filters a child list to non-fork runs', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })
    const fork = session('fork', {
      parentID: 'parent',
      agent: 'explore',
      fork: { sessionID: 'parent', boundary: { type: 'through', messageID: 'm2' } },
    })
    const primary = session('primary', { parentID: 'parent', agent: 'build' })

    expect(subagentSessions([child, fork, primary]).map((item) => item.id)).toEqual([
      'child',
      'primary',
    ])
  })
})

describe('runningSubagents', () => {
  it('keeps every running non-fork child', () => {
    const idle = session('idle', { parentID: 'parent', agent: 'explore' })
    const active = session('active', { parentID: 'parent', agent: 'explore' })
    const fork = session('fork', {
      parentID: 'parent',
      agent: 'explore',
      fork: { sessionID: 'parent', boundary: { type: 'through', messageID: 'm2' } },
    })
    const root = session('root', { agent: 'explore' })

    expect(
      runningSubagents([idle, active, fork, root], {
        active: running,
        fork: running,
        root: running,
      }).map((item) => item.id)
    ).toEqual(['active'])
  })

  it('ignores a missing active map', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })

    expect(runningSubagents([child], undefined)).toEqual([])
  })
})

describe('hasRunningSubagent', () => {
  it('reports a running child run', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })

    expect(hasRunningSubagent([child], { child: running })).toBe(true)
  })

  it('ignores idle, fork, and root sessions', () => {
    const idle = session('idle', { parentID: 'parent', agent: 'explore' })
    const fork = session('fork', {
      parentID: 'parent',
      agent: 'explore',
      fork: { sessionID: 'parent', boundary: { type: 'through', messageID: 'm2' } },
    })
    const root = session('root', { agent: 'explore' })

    expect(
      hasRunningSubagent([idle, fork, root], {
        fork: running,
        root: running,
      })
    ).toBe(false)
  })
})

describe('runningSubagentParentIDs', () => {
  it('adds the parent of a running child run', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })
    const root = session('root', { agent: 'explore' })

    expect([...runningSubagentParentIDs([child, root], { child: running })]).toEqual(['parent'])
  })

  it('ignores idle, forked, and top-level sessions', () => {
    const idle = session('idle', { parentID: 'parent', agent: 'explore' })
    const fork = session('fork', {
      parentID: 'parent',
      agent: 'explore',
      fork: { sessionID: 'parent', boundary: { type: 'through', messageID: 'm2' } },
    })
    const root = session('root', { agent: 'explore' })

    expect(
      runningSubagentParentIDs([idle, fork, root], {
        fork: running,
        root: running,
      })
    ).toEqual(new Set())
  })

  it('counts an agentless child without a catalog lookup', () => {
    const child = session('unknown', { parentID: 'parent' })

    expect([...runningSubagentParentIDs([child], { unknown: running })]).toEqual(['parent'])
  })

  it('returns no parents without an active map', () => {
    const child = session('child', { parentID: 'parent', agent: 'explore' })

    expect(runningSubagentParentIDs([child], undefined)).toEqual(new Set())
  })
})
