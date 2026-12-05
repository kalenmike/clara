import { describe, expect, it } from 'vitest'
import type { ClaraSession, SessionMailboxSignals } from '@clara/sdk'
import { groupThreads, isArchivedSession, isSessionUnread, isSnoozedSession } from './threads.ts'

function session(
  id: string,
  input: {
    updated?: number
    idle?: number
    viewed?: number
    metadata?: ClaraSession['metadata']
    archived?: number
    parentID?: string
    fork?: ClaraSession['fork']
    agent?: string
  } = {}
): ClaraSession {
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
  } as ClaraSession
}

const assistant: SessionMailboxSignals = {
  last: 'assistant',
  awaitingInput: false,
  lastError: false,
  planReply: false,
}

const noSignals = new Map<string, SessionMailboxSignals>()
const notRunning = undefined
const noAwaiting = new Set<string>()

describe('isSnoozedSession', () => {
  it('reads only the boolean snoozed metadata key', () => {
    expect(isSnoozedSession(session('none'))).toBe(false)
    expect(isSnoozedSession(session('string', { metadata: { snoozed: 'true' } }))).toBe(false)
    expect(isSnoozedSession(session('bool', { metadata: { snoozed: true } }))).toBe(true)
  })
})

describe('isArchivedSession', () => {
  it('trusts the archived timestamp', () => {
    expect(isArchivedSession(session('active'))).toBe(false)
    expect(isArchivedSession(session('done', { archived: 10 }))).toBe(true)
  })
})

describe('isSessionUnread', () => {
  it('treats a completed turn without a viewed marker as unread', () => {
    expect(isSessionUnread({ time: { created: 1, updated: 2, idle: 2 } })).toBe(true)
  })

  it('treats a newer idle transition as unread', () => {
    expect(isSessionUnread({ time: { created: 1, updated: 3, idle: 3, viewed: 2 } })).toBe(true)
  })

  it('treats the current idle transition as read', () => {
    expect(isSessionUnread({ time: { created: 1, updated: 2, idle: 2, viewed: 2 } })).toBe(false)
  })

  it('treats a session without an idle transition as read', () => {
    expect(isSessionUnread({ time: { created: 1, updated: 1 } })).toBe(false)
  })

  it('treats a manual unread marker as unread even after a view', () => {
    expect(
      isSessionUnread({ time: { created: 1, updated: 2, idle: 2, viewed: 2, unread: 3 } })
    ).toBe(true)
  })
})

describe('groupThreads', () => {
  it('orders groups inbox, drafts, outbox, snoozed and newest first', () => {
    const signals = new Map<string, SessionMailboxSignals>([
      ['inbox-new', assistant],
      ['inbox-old', assistant],
      ['draft', { ...assistant, last: 'none' }],
      ['outbox', { ...assistant, last: 'user' }],
      ['snoozed', assistant],
    ])

    const rows = groupThreads(
      [
        session('inbox-old', { updated: 2 }),
        session('snoozed', { updated: 6, metadata: { snoozed: true } }),
        session('draft', { updated: 4 }),
        session('inbox-new', { updated: 5 }),
        session('outbox', { updated: 3 }),
      ],
      signals,
      notRunning,
      noAwaiting
    )

    expect(rows.map((row) => row.group)).toEqual(['inbox', 'inbox', 'drafts', 'outbox', 'snoozed'])
    expect(rows.map((row) => row.session.id)).toEqual([
      'inbox-new',
      'inbox-old',
      'draft',
      'outbox',
      'snoozed',
    ])
  })

  it('drops archived sessions entirely', () => {
    const rows = groupThreads(
      [session('active', { updated: 2 }), session('archived', { updated: 5, archived: 500 })],
      noSignals,
      notRunning,
      noAwaiting
    )

    expect(rows.map((row) => row.session.id)).toEqual(['active'])
  })

  it('drops delegated child runs but keeps forks and roots', () => {
    const rows = groupThreads(
      [
        session('root'),
        session('child', { parentID: 'root' }),
        session('fork', {
          parentID: 'root',
          fork: { sessionID: 'root', boundary: { type: 'before', messageID: 'm1' } },
        }),
      ],
      noSignals,
      notRunning,
      noAwaiting
    )

    expect(rows.map((row) => row.session.id).sort()).toEqual(['fork', 'root'])
  })

  it('keeps a snoozed session in Snoozed even while it is running and awaiting input', () => {
    const rows = groupThreads(
      [session('parked', { metadata: { snoozed: true } })],
      new Map([['parked', assistant]]),
      { parked: { type: 'running' } },
      new Set(['parked'])
    )

    expect(rows).toHaveLength(1)
    expect(rows[0]?.group).toBe('snoozed')
    expect(rows[0]?.running).toBe(true)
  })

  it('keeps a running session in Inbox while it waits on a form', () => {
    const rows = groupThreads(
      [session('blocked')],
      new Map([['blocked', assistant]]),
      { blocked: { type: 'running' } },
      new Set(['blocked'])
    )

    expect(rows[0]?.group).toBe('inbox')
  })

  it('keeps a running session in Outbox when nothing waits on the person', () => {
    const rows = groupThreads(
      [session('working')],
      new Map([['working', assistant]]),
      { working: { type: 'running' } },
      noAwaiting
    )

    expect(rows[0]?.group).toBe('outbox')
  })

  it('resolves question, error, plan, and review attention kinds', () => {
    const rows = groupThreads(
      [session('ask'), session('fail'), session('plan', { agent: 'plan' }), session('reply')],
      new Map<string, SessionMailboxSignals>([
        ['ask', { ...assistant, awaitingInput: true }],
        ['fail', { ...assistant, lastError: true }],
        ['plan', { ...assistant, planReply: true }],
        ['reply', assistant],
      ]),
      notRunning,
      noAwaiting
    )

    const byID = new Map(rows.map((row) => [row.session.id, row] as const))
    expect(byID.get('ask')?.kind).toBe('question')
    expect(byID.get('fail')?.kind).toBe('error')
    expect(byID.get('plan')?.kind).toBe('plan')
    expect(byID.get('reply')?.kind).toBe('review')
  })

  it('sets the unread and running flags per row', () => {
    const rows = groupThreads(
      [
        session('unread', { updated: 3, idle: 3 }),
        session('read', { updated: 2, idle: 2, viewed: 2 }),
        session('idle'),
      ],
      new Map([
        ['unread', assistant],
        ['read', assistant],
      ]),
      { idle: { type: 'running' } },
      noAwaiting
    )

    const unread = rows.find((row) => row.session.id === 'unread')
    const read = rows.find((row) => row.session.id === 'read')
    const idle = rows.find((row) => row.session.id === 'idle')

    expect(unread?.unread).toBe(true)
    expect(read?.unread).toBe(false)
    expect(idle?.running).toBe(true)
  })
})
