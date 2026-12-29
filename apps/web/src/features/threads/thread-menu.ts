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

/** Lifecycle facts that remove actions the thread cannot take. */
export type ThreadMenuState = {
  /** An empty draft has nothing to fork, archive, or snooze; only Delete applies. */
  draft?: boolean
  /** Snooze waits until the active run has settled. */
  working?: boolean
}

export type ThreadMenuTarget = {
  thread: ClaraThread
  state?: ThreadMenuState
}

const deleteEntry = (subject: string): ThreadMenuEntry => ({
  action: 'delete',
  label: `Delete ${subject}`,
  destructive: true,
})

/**
 * The thread row's context menu mirrors the right panel's thread actions for
 * snooze/archive, and prepends a hub-owned unread mark when the row allows it.
 * Snooze is hidden once a thread is archived or working, and an archived row
 * reopens. A draft only deletes.
 */
export function threadMenuEntries(
  thread: ClaraThread,
  options: ThreadMenuState & { canMarkUnread?: boolean } = {}
): ThreadMenuEntry[] {
  const noun = 'thread'
  if (options.draft) return [deleteEntry(noun)]

  const archived = isArchivedThread(thread)
  const snoozed = isSnoozedThread(thread)
  const entries: ThreadMenuEntry[] = []

  if (options.canMarkUnread) entries.push({ action: 'mark-unread', label: 'Mark as unread' })

  if (!archived && !options.working) {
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

  entries.push(deleteEntry(noun))

  return entries
}

/**
 * The plural menu used when more than one sidebar row is selected. An action
 * appears only when every selected thread can take it.
 */
export function threadBatchMenuEntries(targets: readonly ThreadMenuState[]): ThreadMenuEntry[] {
  const count = targets.length
  const noun = count === 1 ? 'thread' : 'threads'
  const entries: ThreadMenuEntry[] = []

  if (!targets.some((target) => target.draft || target.working)) {
    entries.push({ action: 'snooze', label: `Snooze ${count} ${noun}` })
  }
  if (!targets.some((target) => target.draft)) {
    entries.push({ action: 'archive', label: `Archive ${count} ${noun}` })
  }
  entries.push(deleteEntry(`${count} ${noun}`))

  return entries
}
