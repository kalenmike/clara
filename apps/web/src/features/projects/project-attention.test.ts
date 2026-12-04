import { describe, expect, it } from 'vitest'
import type { ClaraAgent, ClaraSession } from '@clara/api-contract'
import type { SessionMailboxSignals } from '@clara/shared-types'
import type { ProjectAgentCatalogs } from './project-attention'
import {
  countRunningSubagentSessions,
  filterProjectAttentionSessions,
  summarizeProjectAttention,
} from './project-attention'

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

const AGENTS: ProjectAgentCatalogs = new Map<string, readonly Pick<ClaraAgent, 'id' | 'mode'>[]>([
  [
    'h1',
    [
      { id: 'build', mode: 'primary' },
      { id: 'explore', mode: 'subagent' },
    ],
  ],
])

const assistantReply: SessionMailboxSignals = {
  last: 'assistant',
  awaitingInput: false,
  lastError: false,
  planReply: false,
}

function running(...ids: string[]) {
  return Object.fromEntries(ids.map((id) => [id, { type: 'running' as const }]))
}

describe('filterProjectAttentionSessions', () => {
  it('drops delegated sub-agent runs but keeps forks and primary children', () => {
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
    ]

    expect(filterProjectAttentionSessions(sessions, AGENTS).map((item) => item.id)).toEqual([
      'parent',
      'fork',
      'primary-child',
    ])
  })

  it('holds a child run back until its harness catalog is loaded', () => {
    const child = session('child', { harnessID: 'h1', parentID: 'parent', agent: 'explore' })

    expect(filterProjectAttentionSessions([child], new Map()).map((item) => item.id)).toEqual([])
  })
})

describe('countRunningSubagentSessions', () => {
  it('counts a running delegated child', () => {
    const child = session('child', { harnessID: 'h1', parentID: 'parent', agent: 'explore' })

    expect(countRunningSubagentSessions([child], AGENTS, running('child'))).toBe(1)
  })

  it('ignores idle children, forks, and primary-mode children', () => {
    const sessions = [
      session('idle', { harnessID: 'h1', parentID: 'parent', agent: 'explore' }),
      session('fork', {
        harnessID: 'h1',
        parentID: 'parent',
        agent: 'explore',
        fork: { sessionID: 'parent', boundary: { type: 'before', messageID: 'm1' } },
      }),
      session('primary-child', { harnessID: 'h1', parentID: 'parent', agent: 'build' }),
    ]

    expect(countRunningSubagentSessions(sessions, AGENTS, running('fork', 'primary-child'))).toBe(0)
  })

  it('holds a running child back until its harness catalog is loaded', () => {
    const child = session('child', { harnessID: 'h1', parentID: 'parent', agent: 'explore' })

    expect(countRunningSubagentSessions([child], new Map(), running('child'))).toBe(0)
  })
})

describe('summarizeProjectAttention', () => {
  it('counts an unread finished reply as review', () => {
    const summary = summarizeProjectAttention({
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
    const summary = summarizeProjectAttention({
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
    const summary = summarizeProjectAttention({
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
    const summary = summarizeProjectAttention({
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
    const summary = summarizeProjectAttention({
      sessions: [
        session('question'),
        session('error'),
        session('plan', { agent: 'plan' }),
        session('review'),
        session('review-2'),
      ],
      signals: new Map([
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

  it('adds running delegated children to the running count only', () => {
    const child = session('child', { harnessID: 'h1', parentID: 'parent', agent: 'explore' })
    const summary = summarizeProjectAttention({
      sessions: filterProjectAttentionSessions([child], AGENTS),
      signals: new Map([['child', { ...assistantReply, awaitingInput: true }]]),
      running: running('child'),
      awaitingInput: new Set(),
      runningSubagents: countRunningSubagentSessions([child], AGENTS, running('child')),
    })

    expect(summary.kind).toBeNull()
    expect(summary.running).toBe(1)
  })
})
