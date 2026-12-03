import { describe, expect, it } from 'vitest'
import type { ClaraSession } from '@clara/api-contract'
import type { SessionMailboxSignals } from '@clara/shared-types'
import { summarizeProjectAttention } from './project-attention'

function session(
  id: string,
  input: { idle?: number; viewed?: number; agent?: string } = {}
): ClaraSession {
  const idle = input.idle ?? 10
  return {
    id,
    agent: input.agent,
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

describe('summarizeProjectAttention', () => {
  it('counts an unread finished reply as review', () => {
    const summary = summarizeProjectAttention({
      sessions: [session('run')],
      signals: new Map([['run', assistantReply]]),
      running: undefined,
      awaitingInput: new Set(),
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
    })

    expect(summary.kind).toBeNull()
    expect(summary.counts.review).toBe(0)
  })

  it('shows a question even while the run is still active', () => {
    const summary = summarizeProjectAttention({
      sessions: [session('ask')],
      signals: new Map([['ask', { ...assistantReply, awaitingInput: true }]]),
      running: { ask: { type: 'running' } },
      awaitingInput: new Set(),
    })

    expect(summary.kind).toBe('question')
    expect(summary.counts.question).toBe(1)
    expect(summary.running).toBe(1)
  })

  it('does not call a running session a finished review', () => {
    const summary = summarizeProjectAttention({
      sessions: [session('run')],
      signals: new Map([['run', assistantReply]]),
      running: { run: { type: 'running' } },
      awaitingInput: new Set(),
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
    })

    expect(summary.kind).toBe('question')
    expect(summary.counts).toEqual({ error: 1, question: 1, plan: 1, review: 2 })
  })
})
