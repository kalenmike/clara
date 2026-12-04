import type { ClaraSession } from '@clara/api-contract'
import { isArchivedSession } from './session-archive'
import { isSnoozedSession } from './session-snooze'
import type { SessionWording } from './wording'

export type SessionMenuAction =
  'mark-unread' | 'snooze' | 'unsnooze' | 'archive' | 'reopen' | 'delete'

export type SessionBatchAction = Extract<SessionMenuAction, 'snooze' | 'archive' | 'delete'>

export type SessionMenuEntry = {
  action: SessionMenuAction
  label: string
  destructive?: boolean
}

/**
 * The session row's context menu mirrors the chat header's more menu for
 * snooze/archive, and prepends a hub-owned unread mark when the row allows it.
 * Snooze is hidden once a session is archived, and an archived row reopens.
 */
export function sessionMenuEntries(
  session: ClaraSession,
  wording: Pick<SessionWording, 'lowerSingular'>,
  options: { canMarkUnread?: boolean } = {}
): SessionMenuEntry[] {
  const archived = isArchivedSession(session)
  const snoozed = isSnoozedSession(session)
  const noun = wording.lowerSingular
  const entries: SessionMenuEntry[] = []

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
export function sessionBatchMenuEntries(
  count: number,
  wording: Pick<SessionWording, 'lowerSingular' | 'lowerPlural'>
): SessionMenuEntry[] {
  const noun = count === 1 ? wording.lowerSingular : wording.lowerPlural
  return [
    { action: 'snooze', label: `Snooze ${count} ${noun}` },
    { action: 'archive', label: `Archive ${count} ${noun}` },
    { action: 'delete', label: `Delete ${count} ${noun}`, destructive: true },
  ]
}
