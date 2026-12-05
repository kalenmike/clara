import { describe, expect, it } from 'vitest'
import type { ClaraSession } from '@clara/api-contract'
import { sessionBatchMenuEntries, sessionMenuEntries } from './session-menu'

function session(options: { snoozed?: boolean; archived?: boolean } = {}): ClaraSession {
  return {
    id: 'session-1',
    metadata: options.snoozed ? { snoozed: true } : undefined,
    time: {
      created: 1,
      updated: 1,
      ...(options.archived ? { archived: 2 } : {}),
    },
  } as ClaraSession
}

describe('sessionMenuEntries', () => {
  it('offers snooze, archive, and delete on an active thread', () => {
    expect(sessionMenuEntries(session())).toEqual([
      { action: 'snooze', label: 'Snooze thread' },
      { action: 'archive', label: 'Archive thread' },
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })

  it('offers unsnooze instead of snooze', () => {
    expect(sessionMenuEntries(session({ snoozed: true }))).toEqual([
      { action: 'unsnooze', label: 'Remove from Snoozed' },
      { action: 'archive', label: 'Archive thread' },
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })

  it('hides snooze and reopens an archived thread', () => {
    expect(sessionMenuEntries(session({ archived: true }))).toEqual([
      { action: 'reopen', label: 'Reopen thread' },
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })

  it('prepends mark as unread when the row can be marked', () => {
    expect(sessionMenuEntries(session(), { canMarkUnread: true })).toEqual([
      { action: 'mark-unread', label: 'Mark as unread' },
      { action: 'snooze', label: 'Snooze thread' },
      { action: 'archive', label: 'Archive thread' },
      { action: 'delete', label: 'Delete thread', destructive: true },
    ])
  })
})

describe('sessionBatchMenuEntries', () => {
  it('offers snooze, archive, and delete for a selection', () => {
    expect(sessionBatchMenuEntries(3)).toEqual([
      { action: 'snooze', label: 'Snooze 3 threads' },
      { action: 'archive', label: 'Archive 3 threads' },
      { action: 'delete', label: 'Delete 3 threads', destructive: true },
    ])
  })
})
