import { describe, expect, it } from 'vitest'
import type { ClaraThread, ThreadMailboxSignals } from '@clara/sdk'
import {
  groupThreads,
  isArchivedThread,
  isThreadUnread,
  isSnoozedThread,
  snoozeMetadata,
  unsnoozeMetadata,
} from './threads.ts'

function thread(
  id: string,
  input: {
    updated?: number
    idle?: number
    viewed?: number
    metadata?: ClaraThread['metadata']
    archived?: number
    parentID?: string
    fork?: ClaraThread['fork']
    agent?: string
  } = {}
): ClaraThread {
  const updated = input.updated ?? 1
  return {
    id,
    agent: input.agent,
    parentID: input.parentID,
    fork: input.fork,
    metadata: input.metadata,
    time: {
      created: updated,
      updated,
      ...(input.idle !== undefined ? { idle: input.idle } : {}),
      ...(input.viewed !== undefined ? { viewed: input.viewed } : {}),
      ...(input.archived !== undefined ? { archived: input.archived } : {}),
    },
  } as ClaraThread
}

const assistant: ThreadMailboxSignals = {
  last: 'assistant',
  awaitingInput: false,
  lastError: false,
  planReply: false,
}

const noSignals = new Map<string, ThreadMailboxSignals>()
const notRunning = undefined
const noAwaiting = new Set<string>()

describe('isSnoozedThread', () => {
  it('reads only the boolean snoozed metadata key', () => {
    expect(isSnoozedThread(thread('none'))).toBe(false)
    expect(isSnoozedThread(thread('string', { metadata: { snoozed: 'true' } }))).toBe(false)
    expect(isSnoozedThread(thread('bool', { metadata: { snoozed: true } }))).toBe(true)
  })
})

describe('snoozeMetadata', () => {
  it('adds the snooze marker and keeps other metadata keys', () => {
    expect(snoozeMetadata(undefined)).toEqual({ snoozed: true })
    expect(snoozeMetadata({ pinned: true })).toEqual({ pinned: true, snoozed: true })
  })
})

describe('unsnoozeMetadata', () => {
  it('removes only the snooze marker', () => {
    expect(unsnoozeMetadata(undefined)).toEqual({})
    expect(unsnoozeMetadata({ pinned: true, snoozed: true })).toEqual({ pinned: true })
  })
})

describe('isArchivedThread', () => {
  it('trusts the archived timestamp', () => {
    expect(isArchivedThread(thread('active'))).toBe(false)
    expect(isArchivedThread(thread('done', { archived: 10 }))).toBe(true)
  })
})

describe('isThreadUnread', () => {
  it('treats a completed turn without a viewed marker as unread', () => {
    expect(isThreadUnread({ time: { created: 1, updated: 2, idle: 2 } })).toBe(true)
  })

  it('treats a newer idle transition as unread', () => {
    expect(isThreadUnread({ time: { created: 1, updated: 3, idle: 3, viewed: 2 } })).toBe(true)
  })

  it('treats the current idle transition as read', () => {
    expect(isThreadUnread({ time: { created: 1, updated: 2, idle: 2, viewed: 2 } })).toBe(false)
  })

  it('treats a thread without an idle transition as read', () => {
    expect(isThreadUnread({ time: { created: 1, updated: 1 } })).toBe(false)
  })

  it('treats a manual unread marker as unread even after a view', () => {
    expect(
      isThreadUnread({ time: { created: 1, updated: 2, idle: 2, viewed: 2, unread: 3 } })
    ).toBe(true)
  })
})

describe('groupThreads', () => {
  it('orders groups attention, drafts, working, snoozed and newest first', () => {
    const signals = new Map<string, ThreadMailboxSignals>([
      ['attention-new', assistant],
      ['attention-old', assistant],
      ['draft', { ...assistant, last: 'none' }],
      ['working', { ...assistant, last: 'user' }],
      ['snoozed', assistant],
    ])

    const rows = groupThreads(
      [
        thread('attention-old', { updated: 2 }),
        thread('snoozed', { updated: 6, metadata: { snoozed: true } }),
        thread('draft', { updated: 4 }),
        thread('attention-new', { updated: 5 }),
        thread('working', { updated: 3 }),
      ],
      signals,
      { working: { type: 'running' } },
      noAwaiting
    )

    expect(rows.map((row) => row.group)).toEqual([
      'attention',
      'attention',
      'drafts',
      'working',
      'snoozed',
    ])
    expect(rows.map((row) => row.thread.id)).toEqual([
      'attention-new',
      'attention-old',
      'draft',
      'working',
      'snoozed',
    ])
  })

  it('keeps an idle thread whose newest message is from the user in Attention', () => {
    const rows = groupThreads(
      [thread('human')],
      new Map<string, ThreadMailboxSignals>([['human', { ...assistant, last: 'user' }]]),
      notRunning,
      noAwaiting
    )

    expect(rows[0]?.group).toBe('attention')
  })

  it('drops archived threads entirely', () => {
    const rows = groupThreads(
      [thread('active', { updated: 2 }), thread('archived', { updated: 5, archived: 500 })],
      noSignals,
      notRunning,
      noAwaiting
    )

    expect(rows.map((row) => row.thread.id)).toEqual(['active'])
  })

  it('drops delegated child runs but keeps forks and roots', () => {
    const rows = groupThreads(
      [
        thread('root'),
        thread('child', { parentID: 'root' }),
        thread('fork', {
          parentID: 'root',
          fork: { threadID: 'root', boundary: { type: 'before', messageID: 'm1' } },
        }),
      ],
      noSignals,
      notRunning,
      noAwaiting
    )

    expect(rows.map((row) => row.thread.id).sort()).toEqual(['fork', 'root'])
  })

  it('keeps a snoozed thread in Snoozed even while it is running and awaiting input', () => {
    const rows = groupThreads(
      [thread('parked', { metadata: { snoozed: true } })],
      new Map([['parked', assistant]]),
      { parked: { type: 'running' } },
      new Set(['parked'])
    )

    expect(rows).toHaveLength(1)
    expect(rows[0]?.group).toBe('snoozed')
    expect(rows[0]?.running).toBe(true)
  })

  it('keeps a running thread in Attention while it waits on a form', () => {
    const rows = groupThreads(
      [thread('blocked')],
      new Map([['blocked', assistant]]),
      { blocked: { type: 'running' } },
      new Set(['blocked'])
    )

    expect(rows[0]?.group).toBe('attention')
  })

  it('keeps a running thread in Working when nothing waits on the person', () => {
    const rows = groupThreads(
      [thread('working')],
      new Map([['working', assistant]]),
      { working: { type: 'running' } },
      noAwaiting
    )

    expect(rows[0]?.group).toBe('working')
  })

  it('resolves question, error, plan, and review attention kinds', () => {
    const rows = groupThreads(
      [thread('ask'), thread('fail'), thread('plan', { agent: 'plan' }), thread('reply')],
      new Map<string, ThreadMailboxSignals>([
        ['ask', { ...assistant, awaitingInput: true }],
        ['fail', { ...assistant, lastError: true }],
        ['plan', { ...assistant, planReply: true }],
        ['reply', assistant],
      ]),
      notRunning,
      noAwaiting
    )

    const byID = new Map(rows.map((row) => [row.thread.id, row] as const))
    expect(byID.get('ask')?.kind).toBe('question')
    expect(byID.get('fail')?.kind).toBe('error')
    expect(byID.get('plan')?.kind).toBe('plan')
    expect(byID.get('reply')?.kind).toBe('review')
  })

  it('sets the unread and running flags per row', () => {
    const rows = groupThreads(
      [
        thread('unread', { updated: 3, idle: 3 }),
        thread('read', { updated: 2, idle: 2, viewed: 2 }),
        thread('idle'),
      ],
      new Map([
        ['unread', assistant],
        ['read', assistant],
      ]),
      { idle: { type: 'running' } },
      noAwaiting
    )

    const unread = rows.find((row) => row.thread.id === 'unread')
    const read = rows.find((row) => row.thread.id === 'read')
    const idle = rows.find((row) => row.thread.id === 'idle')

    expect(unread?.unread).toBe(true)
    expect(read?.unread).toBe(false)
    expect(idle?.running).toBe(true)
  })
})
