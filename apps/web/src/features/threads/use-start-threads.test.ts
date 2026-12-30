import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { resolveStartThreadMark, selectRecentStartThreads } from './use-start-threads'

function thread(
  id: string,
  updated: number,
  metadata?: ClaraThread['metadata'],
  archived?: number
): ClaraThread {
  return {
    id,
    metadata,
    time: { created: updated, updated, ...(archived ? { archived } : {}) },
  } as ClaraThread
}

describe('selectRecentStartThreads', () => {
  it('keeps the three newest active threads', () => {
    const threads = Array.from({ length: 5 }, (_, index) => thread(`t${index}`, index))

    const recent = selectRecentStartThreads(threads)

    expect(recent.map((item) => item.id)).toEqual(['t4', 't3', 't2'])
  })

  it('drops archived and snoozed threads before limiting', () => {
    const threads = [
      thread('archived', 10, {}, 100),
      thread('snoozed', 9, { snoozed: true }),
      thread('newest', 8),
      thread('older', 1),
    ]

    expect(selectRecentStartThreads(threads).map((item) => item.id)).toEqual(['newest', 'older'])
  })

  it('returns no rows for an empty list', () => {
    expect(selectRecentStartThreads([])).toEqual([])
  })
})

describe('resolveStartThreadMark', () => {
  const reply = { last: 'assistant' } as ThreadMailboxSignals

  function mark(
    options: {
      signals?: ThreadMailboxSignals
      running?: boolean
      awaitingInput?: boolean
      subagents?: boolean
      background?: boolean
      mode?: string
      time?: Partial<ClaraThread['time']>
    } = {}
  ) {
    const item = {
      ...thread('t', 1),
      agent: options.mode,
      time: { created: 1, updated: 1, ...options.time },
    } as ClaraThread
    return resolveStartThreadMark(item, {
      signals: new Map(options.signals ? [['t', options.signals]] : []),
      running: options.running ? { t: {} } : {},
      waiting: options.background ? { t: { type: 'background', count: 1 } } : undefined,
      awaitingInput: new Set(options.awaitingInput ? ['t'] : []),
      runningSubagentParents: new Set(options.subagents ? ['t'] : []),
    })
  }

  it('marks a running thread, and lets a question win over it', () => {
    expect(mark({ signals: reply, running: true }).status).toBe('active')
    expect(mark({ signals: reply, running: true, awaitingInput: true }).status).toBe('question')
  })

  it('marks failed runs, ready plans, and replies', () => {
    expect(mark({ signals: { ...reply, lastError: true } }).status).toBe('error')
    expect(mark({ signals: { ...reply, planReply: true }, mode: 'plan' }).status).toBe('plan')
    expect(mark({ signals: reply }).status).toBe('review')
  })

  it('separates unread replies from seen ones', () => {
    expect(mark({ signals: reply, time: { idle: 5 } }).unread).toBe(true)
    expect(mark({ signals: reply, time: { idle: 5, viewed: 5 } }).unread).toBe(false)
  })

  it('keeps a draft idle and never unread', () => {
    const signals = { last: 'none' } as ThreadMailboxSignals

    expect(mark({ signals, time: { idle: 5 } })).toEqual({
      status: 'idle',
      unread: false,
      waiting: false,
    })
  })

  it('reports running sub-agents only for an Attention thread', () => {
    expect(mark({ signals: reply, subagents: true }).waiting).toBe(true)
    expect(mark({ signals: reply, running: true, subagents: true }).waiting).toBe(false)
  })

  it('keeps background waiting without making the turn active', () => {
    const marked = mark({ signals: reply, background: true })
    expect(marked.status).toBe('review')
    expect(marked.waiting).toBe(true)
  })
})
