import type { ClaraThread } from '@clara/api-contract'
import { isArchivedThread } from './thread-archive'
import { isSnoozedThread } from './thread-snooze'

export type ThreadMenuAction =
  'mark-unread' | 'snooze' | 'unsnooze' | 'archive' | 'reopen' | 'delete'

export type ThreadBatchAction = Extract<ThreadMenuAction, 'snooze' | 'archive' | 'delete'>

export type ThreadMenuEntry = {
  action: ThreadMenuAction
  label: string
  destructive?: boolean
}

/**
 * The thread row's context menu mirrors the right panel's thread actions for
 * snooze/archive, and prepends a hub-owned unread mark when the row allows it.
 * Snooze is hidden once a thread is archived, and an archived row reopens.
 */
export function threadMenuEntries(
  thread: ClaraThread,
  options: { canMarkUnread?: boolean } = {}
): ThreadMenuEntry[] {
  const archived = isArchivedThread(thread)
  const snoozed = isSnoozedThread(thread)
  const noun = 'thread'
  const entries: ThreadMenuEntry[] = []

  if (options.canMarkUnread) entries.push({ action: 'mark-unread', label: 'Mark as unread' })

  if (!archived) {
    entries.push(
      snoozed
        ? { action: 'unsnooze', label: 'Remove from Snoozed' }
        : { action: 'snooze', label: `Snooze ${noun}` }
    )
  }

  entries.push(
    archived
      ? { action: 'reopen', label: `Reopen ${noun}` }
      : { action: 'archive', label: `Archive ${noun}` }
  )

  entries.push({ action: 'delete', label: `Delete ${noun}`, destructive: true })

  return entries
}

/** The plural menu used when more than one sidebar row is selected. */
export function threadBatchMenuEntries(count: number): ThreadMenuEntry[] {
  const noun = count === 1 ? 'thread' : 'threads'
  return [
    { action: 'snooze', label: `Snooze ${count} ${noun}` },
    { action: 'archive', label: `Archive ${count} ${noun}` },
    { action: 'delete', label: `Delete ${count} ${noun}`, destructive: true },
  ]
}
