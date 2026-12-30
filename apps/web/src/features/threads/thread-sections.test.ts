import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import {
  groupThreadsByMailbox,
  mergeThreadLists,
  mergeThreadPages,
  splitArchivedThreadsByDay,
} from './thread-sections'

function thread(
  id: string,
  updated: number,
  metadata?: ClaraThread['metadata'],
  archived?: number,
  inboxed?: number
): ClaraThread {
  return {
    id,
    metadata,
    time: {
      created: updated,
      updated,
      ...(archived ? { archived } : {}),
      ...(inboxed !== undefined ? { inboxed } : {}),
    },
  } as ClaraThread
}

const signals = new Map()
const running = undefined
const awaitingInput = new Set<string>()

describe('groupThreadsByMailbox', () => {
  it('splits threads into the mailbox sections', () => {
    const active = thread('active', 4)
    const archived = thread('archived', 3, {}, 300)
    const snoozed = thread('snoozed', 2, { snoozed: true })
    const human = thread('human', 1, {})

    const groups = groupThreadsByMailbox(
      [active, archived, snoozed, human],
      signals,
      running,
      awaitingInput
    )

    expect(groups.attention.map((item) => item.id)).toEqual(['active', 'human'])
    expect(groups.archived.map((item) => item.id)).toEqual(['archived'])
    expect(groups.snoozed.map((item) => item.id)).toEqual(['snoozed'])
    expect(groups.working).toHaveLength(0)
    expect(groups.drafts).toHaveLength(0)
  })

  it('keeps archived threads out of Snoozed and newest first', () => {
    const older = thread('older', 2)
    const newer = thread('newer', 5)
    const archived = thread('archived', 4, { snoozed: true }, 300)

    const groups = groupThreadsByMailbox([older, archived, newer], signals, running, awaitingInput)

    expect(groups.attention.map((item) => item.id)).toEqual(['newer', 'older'])
    expect(groups.archived.map((item) => item.id)).toEqual(['archived'])
    expect(groups.snoozed).toHaveLength(0)
  })

  it('orders Archived by archive time, not last message time', () => {
    const oldMessageArchivedToday = thread('new-archive', 1, {}, 500)
    const newMessageArchivedYesterday = thread('old-archive', 900, {}, 300)

    const groups = groupThreadsByMailbox(
      [newMessageArchivedYesterday, oldMessageArchivedToday],
      signals,
      running,
      awaitingInput
    )

    expect(groups.archived.map((item) => item.id)).toEqual(['new-archive', 'old-archive'])
  })

  it('orders Attention by when a thread last entered it, not its last message', () => {
    const returned = thread('returned', 1, undefined, undefined, 5)
    const recentMessage = thread('recent-message', 4)
    const archived = thread('archived', 3, {}, 300, 6)

    const groups = groupThreadsByMailbox(
      [recentMessage, returned, archived],
      signals,
      running,
      awaitingInput
    )

    expect(groups.attention.map((item) => item.id)).toEqual(['returned', 'recent-message'])
    expect(groups.archived.map((item) => item.id)).toEqual(['archived'])
  })

  it('keeps Working order on last message time when inboxed differs', () => {
    const olderMessage = thread('older-message', 2, undefined, undefined, 5)
    const newerMessage = thread('newer-message', 4)
    const workingSignals: ReadonlyMap<string, ThreadMailboxSignals> = new Map([
      [
        'older-message',
        { last: 'assistant', awaitingInput: false, lastError: false, planReply: false },
      ],
      [
        'newer-message',
        { last: 'assistant', awaitingInput: false, lastError: false, planReply: false },
      ],
    ])

    const groups = groupThreadsByMailbox(
      [olderMessage, newerMessage],
      workingSignals,
      { 'older-message': { type: 'running' }, 'newer-message': { type: 'running' } },
      new Set()
    )

    expect(groups.attention).toHaveLength(0)
    expect(groups.working.map((item) => item.id)).toEqual(['newer-message', 'older-message'])
  })

  it('keeps archived and snoozed threads from the full merge', () => {
    const active = thread('active', 4)
    const archived = thread('archived', 3, {}, 300)
    const snoozed = thread('snoozed', 2, { snoozed: true })

    const groups = groupThreadsByMailbox(
      mergeThreadLists([active, snoozed], [archived]),
      signals,
      running,
      awaitingInput
    )

    expect(groups.attention.map((item) => item.id)).toEqual(['active'])
    expect(groups.archived.map((item) => item.id)).toEqual(['archived'])
    expect(groups.snoozed.map((item) => item.id)).toEqual(['snoozed'])
  })

  it('prefers the archived copy of a thread returned by both lists', () => {
    const active = thread('shared', 4)
    const archived = thread('shared', 3, {}, 300)

    const merged = mergeThreadLists([active], [archived])

    expect(merged).toEqual([archived])
  })

  it('keeps a running thread in Attention while it waits on a form', () => {
    const blocked = thread('blocked', 4)
    const signals: ReadonlyMap<string, ThreadMailboxSignals> = new Map([
      ['blocked', { last: 'assistant', awaitingInput: true, lastError: false, planReply: false }],
    ])

    const groups = groupThreadsByMailbox(
      [blocked],
      signals,
      { blocked: { type: 'running' } },
      new Set()
    )

    expect(groups.attention.map((item) => item.id)).toEqual(['blocked'])
    expect(groups.working).toHaveLength(0)
  })

  it('keeps a running thread in Working when nothing waits on the person', () => {
    const working = thread('working', 4)
    const signals: ReadonlyMap<string, ThreadMailboxSignals> = new Map([
      ['working', { last: 'assistant', awaitingInput: false, lastError: false, planReply: false }],
    ])

    const groups = groupThreadsByMailbox(
      [working],
      signals,
      { working: { type: 'running' } },
      new Set()
    )

    expect(groups.working.map((item) => item.id)).toEqual(['working'])
    expect(groups.attention).toHaveLength(0)
  })
})

describe('splitArchivedThreadsByDay', () => {
  const dayStart = new Date(2026, 11, 29).getTime()

  it('splits rows archived at or after local midnight from older rows', () => {
    const atMidnight = thread('at-midnight', 1, {}, dayStart)
    const beforeMidnight = thread('before-midnight', 1, {}, dayStart - 1)
    const midday = thread('midday', 1, {}, dayStart + 12 * 3_600_000)

    const split = splitArchivedThreadsByDay([midday, atMidnight, beforeMidnight], dayStart)

    expect(split.today.map((item) => item.id)).toEqual(['midday', 'at-midnight'])
    expect(split.older.map((item) => item.id)).toEqual(['before-midnight'])
  })

  it('falls back to the update time when a row has no archive time', () => {
    const fallback = thread('fallback', dayStart + 1)
    const older = thread('older', dayStart - 1, {}, dayStart - 2)

    const split = splitArchivedThreadsByDay([fallback, older], dayStart)

    expect(split.today.map((item) => item.id)).toEqual(['fallback'])
    expect(split.older.map((item) => item.id)).toEqual(['older'])
  })

  it('keeps one side empty when every row is from today or older', () => {
    const today = thread('today', 1, {}, dayStart)
    const older = thread('older', 1, {}, dayStart - 1)

    expect(splitArchivedThreadsByDay([today], dayStart)).toEqual({ today: [today], older: [] })
    expect(splitArchivedThreadsByDay([older], dayStart)).toEqual({ today: [], older: [older] })
  })
})

describe('mergeThreadPages', () => {
  it('flattens cursor pages in order', () => {
    const first = thread('first', 5)
    const second = thread('second', 4)

    expect(mergeThreadPages([[first], [second]])).toEqual([first, second])
  })

  it('keeps the first copy when a thread repeats across pages', () => {
    const newest = thread('shared', 4)
    const older = thread('older', 3)
    const repeated = thread('shared', 2)

    expect(mergeThreadPages([[newest, older], [repeated]])).toEqual([newest, older])
  })

  it('returns an empty list when there are no pages', () => {
    expect(mergeThreadPages([])).toEqual([])
  })
})
