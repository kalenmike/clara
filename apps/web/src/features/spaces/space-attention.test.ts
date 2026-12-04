import { describe, expect, it } from 'vitest'
import type { ClaraSession } from '@clara/api-contract'
import type { SessionMailboxSignals } from '@clara/shared-types'
import {
  countRunningSubagentSessions,
  filterSpaceAttentionSessions,
  summarizeSpaceAttention,
} from './space-attention'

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

function running(...ids: string[]) {
  return Object.fromEntries(ids.map((id) => [id, { type: 'running' as const }]))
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

  it('lights a space whose only running work is a child run', () => {
    const child = session('child', { harnessID: 'h1', parentID: 'parent', agent: 'explore' })
    const summary = summarizeSpaceAttention({
      sessions: filterSpaceAttentionSessions([child]),
      signals: new Map([]),
      running: running('child'),
      awaitingInput: new Set(),
      runningSubagents: countRunningSubagentSessions([child], running('child')),
    })

    expect(summary.kind).toBeNull()
    expect(summary.running).toBe(1)
  })
})
