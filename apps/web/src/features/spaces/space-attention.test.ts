import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { filterSpaceAttentionThreads, summarizeSpaceAttention } from './space-attention'

function thread(
  id: string,
  input: {
    idle?: number
    viewed?: number
    agent?: string
    harnessID?: string
    parentID?: string
    fork?: ClaraThread['fork']
  } = {}
): ClaraThread {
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
  } as ClaraThread
}

const assistantReply: ThreadMailboxSignals = {
  last: 'assistant',
  awaitingInput: false,
  lastError: false,
  planReply: false,
}

function running(...ids: string[]) {
  return Object.fromEntries(ids.map((id) => [id, { type: 'running' as const }]))
}

describe('filterSpaceAttentionThreads', () => {
  it('drops every child run but keeps forks and roots', () => {
    const threads = [
      thread('parent', { harnessID: 'h1', agent: 'build' }),
      thread('child', { harnessID: 'h1', parentID: 'parent', agent: 'explore' }),
      thread('fork', {
        harnessID: 'h1',
        parentID: 'parent',
        agent: 'explore',
        fork: { threadID: 'parent', boundary: { type: 'before', messageID: 'm1' } },
      }),
      thread('primary-child', { harnessID: 'h1', parentID: 'parent', agent: 'build' }),
      thread('agentless', { parentID: 'parent' }),
    ]

    expect(filterSpaceAttentionThreads(threads).map((item) => item.id)).toEqual(['parent', 'fork'])
  })
})

type SummaryInput = Parameters<typeof summarizeSpaceAttention>[0]

function summarize(input: Partial<SummaryInput>) {
  return summarizeSpaceAttention({
    threads: [],
    signals: new Map(),
    running: undefined,
    waiting: undefined,
    awaitingInput: new Set(),
    runningSubagentParents: new Set(),
    ...input,
  })
}

const seen = { idle: 10, viewed: 10 }
const signals = new Map<string, ThreadMailboxSignals>([
  ['question', { ...assistantReply, awaitingInput: true }],
  ['error', { ...assistantReply, lastError: true }],
  ['plan', { ...assistantReply, planReply: true }],
  ['review', assistantReply],
])

describe('summarizeSpaceAttention', () => {
  it('reports nothing for a quiet space', () => {
    expect(summarize({})).toEqual({ status: null, unread: false, waiting: false })
    expect(summarize({ threads: [thread('quiet')] }).status).toBeNull()
  })

  it.each(['question', 'error', 'plan', 'review'] as const)(
    'keeps a %s thread marked whether or not it was seen',
    (status) => {
      const agent = status === 'plan' ? 'plan' : undefined

      expect(summarize({ threads: [thread(status, { agent })], signals })).toMatchObject({
        status,
        unread: true,
      })
      expect(summarize({ threads: [thread(status, { agent, ...seen })], signals })).toMatchObject({
        status,
        unread: false,
      })
    }
  )

  it('shows a question even while the run is still active', () => {
    const summary = summarize({
      threads: [thread('question', seen), thread('error')],
      signals,
      running: running('question'),
    })

    expect(summary).toMatchObject({ status: 'question', unread: false })
  })

  it('picks a pending permission as a question', () => {
    const summary = summarize({
      threads: [thread('review')],
      signals,
      awaitingInput: new Set(['review']),
    })

    expect(summary.status).toBe('question')
  })

  it('orders unread states by urgency', () => {
    const review = thread('review')
    const plan = thread('plan', { agent: 'plan' })
    const error = thread('error')

    expect(summarize({ threads: [review, plan], signals }).status).toBe('plan')
    expect(summarize({ threads: [review, plan, error], signals }).status).toBe('error')
  })

  it('puts an unread reply ahead of a failure that was already seen', () => {
    const summary = summarize({ threads: [thread('error', seen), thread('review')], signals })

    expect(summary).toMatchObject({ status: 'review', unread: true })
  })

  it('places running work between unread and seen states', () => {
    const active = running('run')

    expect(
      summarize({ threads: [thread('run', seen), thread('review')], signals, running: active })
        .status
    ).toBe('review')
    expect(
      summarize({ threads: [thread('run', seen), thread('error', seen)], signals, running: active })
        .status
    ).toBe('active')
  })

  it('does not call a running thread a finished review', () => {
    const summary = summarize({
      threads: [thread('review')],
      signals,
      running: running('review'),
    })

    expect(summary.status).toBe('active')
  })

  it('marks a space whose only running work is a child run', () => {
    const summary = summarize({ runningSubagentParents: new Set(['parent']) })

    expect(summary).toEqual({ status: 'active', unread: false, waiting: false })
  })

  it('pulses only when the thread behind the mark has a running child', () => {
    const threads = [thread('review'), thread('error', seen)]

    expect(summarize({ threads, signals, runningSubagentParents: new Set(['review']) })).toEqual({
      status: 'review',
      unread: true,
      waiting: true,
    })
    expect(summarize({ threads, signals, runningSubagentParents: new Set(['error']) })).toEqual({
      status: 'review',
      unread: true,
      waiting: false,
    })
  })

  it('keeps a space waiting while a thread still owns background work', () => {
    const summary = summarize({
      threads: [thread('review')],
      signals,
      waiting: { review: { type: 'background', count: 1 } },
    })

    expect(summary).toEqual({ status: 'review', unread: true, waiting: true })
  })
})
