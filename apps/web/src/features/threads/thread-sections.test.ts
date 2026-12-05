import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import type { ThreadMailboxSignals } from '@clara/shared-types'
import { groupThreadsByMailbox, mergeThreadLists, mergeThreadPages } from './thread-sections'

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

    expect(groups.inbox.map((item) => item.id)).toEqual(['active', 'human'])
    expect(groups.archived.map((item) => item.id)).toEqual(['archived'])
    expect(groups.snoozed.map((item) => item.id)).toEqual(['snoozed'])
    expect(groups.outbox).toHaveLength(0)
    expect(groups.drafts).toHaveLength(0)
  })

  it('keeps archived threads out of Snoozed and newest first', () => {
    const older = thread('older', 2)
    const newer = thread('newer', 5)
    const archived = thread('archived', 4, { snoozed: true }, 300)

    const groups = groupThreadsByMailbox([older, archived, newer], signals, running, awaitingInput)

    expect(groups.inbox.map((item) => item.id)).toEqual(['newer', 'older'])
    expect(groups.archived.map((item) => item.id)).toEqual(['archived'])
    expect(groups.snoozed).toHaveLength(0)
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

    expect(groups.inbox.map((item) => item.id)).toEqual(['active'])
    expect(groups.archived.map((item) => item.id)).toEqual(['archived'])
    expect(groups.snoozed.map((item) => item.id)).toEqual(['snoozed'])
  })

  it('prefers the archived copy of a thread returned by both lists', () => {
    const active = thread('shared', 4)
    const archived = thread('shared', 3, {}, 300)

    const merged = mergeThreadLists([active], [archived])

    expect(merged).toEqual([archived])
  })

  it('keeps a running thread in Inbox while it waits on a form', () => {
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

    expect(groups.inbox.map((item) => item.id)).toEqual(['blocked'])
    expect(groups.outbox).toHaveLength(0)
  })

  it('keeps a running thread in Outbox when nothing waits on the person', () => {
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

    expect(groups.outbox.map((item) => item.id)).toEqual(['working'])
    expect(groups.inbox).toHaveLength(0)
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
