import { describe, expect, it } from 'vitest'
import type { ClaraSession, ClaraSpace, SessionMailboxSignals } from '@clara/sdk'
import type { AttentionKind } from '../types.ts'
import {
  countRunningSubagentSessions,
  filterSpaceAttentionSessions,
  slotViews,
  summarizeSpaceAttention,
} from './attention.ts'

function session(
  id: string,
  input: {
    idle?: number
    viewed?: number
    agent?: string
    harnessID?: string
    parentID?: string
    fork?: ClaraSession['fork']
  } = {}
): ClaraSession {
  const idle = input.idle ?? 10
  return {
    id,
    agent: input.agent,
    harnessID: input.harnessID,
    parentID: input.parentID,
    fork: input.fork,
    time: {
      created: 1,
      updated: idle,
      idle,
      ...(input.viewed !== undefined ? { viewed: input.viewed } : {}),
    },
  } as ClaraSession
}

const assistantReply: SessionMailboxSignals = {
  last: 'assistant',
  awaitingInput: false,
  lastError: false,
  planReply: false,
}

function running(...ids: string[]): Record<string, unknown> {
  return Object.fromEntries(ids.map((id) => [id, { type: 'running' as const }]))
}

function space(id: string): ClaraSpace {
  return { id } as ClaraSpace
}

describe('filterSpaceAttentionSessions', () => {
  it('drops every child run but keeps forks and roots', () => {
    const sessions = [
      session('parent', { harnessID: 'h1', agent: 'build' }),
      session('child', { harnessID: 'h1', parentID: 'parent', agent: 'explore' }),
      session('fork', {
        harnessID: 'h1',
        parentID: 'parent',
        agent: 'explore',
        fork: { sessionID: 'parent', boundary: { type: 'before', messageID: 'm1' } },
      }),
      session('primary-child', { harnessID: 'h1', parentID: 'parent', agent: 'build' }),
      session('agentless', { parentID: 'parent' }),
    ]

    expect(filterSpaceAttentionSessions(sessions).map((item) => item.id)).toEqual([
      'parent',
      'fork',
    ])
  })
})

describe('countRunningSubagentSessions', () => {
  it('counts a running child without waiting on a catalog', () => {
    const child = session('child', { harnessID: 'h1', parentID: 'parent', agent: 'explore' })

    expect(countRunningSubagentSessions([child], running('child'))).toBe(1)
  })

  it('counts every running non-fork child and ignores forks and roots', () => {
    const sessions = [
      session('idle', { harnessID: 'h1', parentID: 'parent', agent: 'explore' }),
      session('fork', {
        harnessID: 'h1',
        parentID: 'parent',
        agent: 'explore',
        fork: { sessionID: 'parent', boundary: { type: 'before', messageID: 'm1' } },
      }),
      session('primary-child', { harnessID: 'h1', parentID: 'parent', agent: 'build' }),
      session('root', { harnessID: 'h1', agent: 'build' }),
    ]

    expect(countRunningSubagentSessions(sessions, running('fork', 'primary-child', 'root'))).toBe(1)
  })

  it('needs an active map', () => {
    const child = session('child', { parentID: 'parent' })

    expect(countRunningSubagentSessions([child], undefined)).toBe(0)
  })
})

describe('summarizeSpaceAttention', () => {
  it('counts an unread finished reply as review', () => {
    const summary = summarizeSpaceAttention({
      sessions: [session('run')],
      signals: new Map([['run', assistantReply]]),
      running: undefined,
      awaitingInput: new Set(),
      runningSubagents: 0,
    })

    expect(summary.kind).toBe('review')
    expect(summary.counts.review).toBe(1)
  })

  it('ignores a finished reply that has already been viewed', () => {
    const summary = summarizeSpaceAttention({
      sessions: [session('run', { idle: 10, viewed: 10 })],
      signals: new Map([['run', assistantReply]]),
      running: undefined,
      awaitingInput: new Set(),
      runningSubagents: 0,
    })

    expect(summary.kind).toBeNull()
    expect(summary.counts.review).toBe(0)
  })

  it('shows a question even while the run is still active', () => {
    const summary = summarizeSpaceAttention({
      sessions: [session('ask')],
      signals: new Map([['ask', { ...assistantReply, awaitingInput: true }]]),
      running: running('ask'),
      awaitingInput: new Set(),
      runningSubagents: 0,
    })

    expect(summary.kind).toBe('question')
    expect(summary.counts.question).toBe(1)
    expect(summary.running).toBe(1)
  })

  it('does not call a running session a finished review', () => {
    const summary = summarizeSpaceAttention({
      sessions: [session('run')],
      signals: new Map([['run', assistantReply]]),
      running: running('run'),
      awaitingInput: new Set(),
      runningSubagents: 0,
    })

    expect(summary.kind).toBeNull()
    expect(summary.counts.review).toBe(0)
    expect(summary.running).toBe(1)
  })

  it('picks the most urgent kind and keeps every count', () => {
    const summary = summarizeSpaceAttention({
      sessions: [
        session('question'),
        session('error'),
        session('plan', { agent: 'plan' }),
        session('review'),
        session('review-2'),
      ],
      signals: new Map<string, SessionMailboxSignals>([
        ['question', { ...assistantReply, awaitingInput: true }],
        ['error', { ...assistantReply, lastError: true }],
        ['plan', { ...assistantReply, planReply: true }],
        ['review', assistantReply],
        ['review-2', assistantReply],
      ]),
      running: undefined,
      awaitingInput: new Set(['question']),
      runningSubagents: 0,
    })

    expect(summary.kind).toBe('question')
    expect(summary.counts).toEqual({ error: 1, question: 1, plan: 1, review: 2 })
  })

  it('lights a space whose only running work is a child run', () => {
    const child = session('child', { harnessID: 'h1', parentID: 'parent', agent: 'explore' })
    const summary = summarizeSpaceAttention({
      sessions: filterSpaceAttentionSessions([child]),
      signals: new Map(),
      running: running('child'),
      awaitingInput: new Set(),
      runningSubagents: countRunningSubagentSessions([child], running('child')),
    })

    expect(summary.kind).toBeNull()
    expect(summary.running).toBe(1)
  })
})

describe('slotViews', () => {
  it('returns exactly five slots in configured order with the active flag', () => {
    const slots = slotViews(
      [space('a'), space('b'), space('c')],
      ['c', 'a', 'missing'],
      new Map<string, { kind: AttentionKind | null; running: number }>([
        ['c', { kind: 'question', running: 2 }],
        ['a', { kind: null, running: 1 }],
      ]),
      'a'
    )

    expect(slots).toHaveLength(5)
    expect(slots.map((slot) => slot.index)).toEqual([0, 1, 2, 3, 4])
    expect(slots[0]?.space?.id).toBe('c')
    expect(slots[0]?.kind).toBe('question')
    expect(slots[0]?.running).toBe(2)
    expect(slots[0]?.active).toBe(false)
    expect(slots[1]?.space?.id).toBe('a')
    expect(slots[1]?.kind).toBeNull()
    expect(slots[1]?.running).toBe(1)
    expect(slots[1]?.active).toBe(true)
    expect(slots[2]?.space).toBeUndefined()
    expect(slots[2]?.kind).toBeNull()
    expect(slots[2]?.running).toBe(0)
    expect(slots[3]?.space).toBeUndefined()
    expect(slots[4]?.space).toBeUndefined()
  })

  it('caps the header at five configured spaces', () => {
    const slots = slotViews(
      ['a', 'b', 'c', 'd', 'e', 'f'].map(space),
      ['a', 'b', 'c', 'd', 'e', 'f'],
      new Map(),
      'f'
    )

    expect(slots).toHaveLength(5)
    expect(slots.map((slot) => slot.space?.id)).toEqual(['a', 'b', 'c', 'd', 'e'])
    expect(slots.every((slot) => !slot.active)).toBe(true)
  })
})
