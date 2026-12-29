import { describe, expect, it } from 'vitest'
import type { ClaraThread } from '@clara/api-contract'
import { threadBatchMenuEntries, threadMenuEntries } from './thread-menu'

function thread(options: { snoozed?: boolean; archived?: boolean } = {}): ClaraThread {
  return {
    id: 'thread-1',
    metadata: options.snoozed ? { snoozed: true } : undefined,
    time: {
      created: 1,
      updated: 1,
      ...(options.archived ? { archived: 2 } : {}),
    },
  } as ClaraThread
}

describe('threadMenuEntries', () => {
  it('offers snooze, archive, and delete on an active thread', () => {
    expect(threadMenuEntries(thread())).toEqual([
      { action: 'snooze', label: 'Snooze thread' },
      { action: 'archive', label: 'Archive thread' },
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })

  it('offers unsnooze instead of snooze', () => {
    expect(threadMenuEntries(thread({ snoozed: true }))).toEqual([
      { action: 'unsnooze', label: 'Remove from Snoozed' },
      { action: 'archive', label: 'Archive thread' },
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })

  it('hides snooze and reopens an archived thread', () => {
    expect(threadMenuEntries(thread({ archived: true }))).toEqual([
      { action: 'reopen', label: 'Reopen thread' },
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })

  it('prepends mark as unread when the row can be marked', () => {
    expect(threadMenuEntries(thread(), { canMarkUnread: true })).toEqual([
      { action: 'mark-unread', label: 'Mark as unread' },
      { action: 'snooze', label: 'Snooze thread' },
      { action: 'archive', label: 'Archive thread' },
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })

  it('hides snooze while the thread is working', () => {
    expect(threadMenuEntries(thread(), { working: true })).toEqual([
      { action: 'archive', label: 'Archive thread' },
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })

  it('offers only delete on an empty draft', () => {
    expect(threadMenuEntries(thread(), { draft: true, canMarkUnread: true })).toEqual([
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })
})

describe('threadBatchMenuEntries', () => {
  it('offers snooze, archive, and delete for a selection', () => {
    expect(threadBatchMenuEntries([{}, {}, {}])).toEqual([
      { action: 'snooze', label: 'Snooze 3 threads' },
      { action: 'archive', label: 'Archive 3 threads' },
      { action: 'delete', label: 'Delete 3 threads', destructive: true },
    ])
  })

  it('hides snooze when any selected thread is working', () => {
    expect(threadBatchMenuEntries([{}, { working: true }])).toEqual([
      { action: 'archive', label: 'Archive 2 threads' },
      { action: 'delete', label: 'Delete 2 threads', destructive: true },
    ])
  })

  it('offers only delete when the selection contains a draft', () => {
    expect(threadBatchMenuEntries([{}, { draft: true }])).toEqual([
      { action: 'delete', label: 'Delete 2 threads', destructive: true },
    ])
  })
})
