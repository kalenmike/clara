import { useMemo } from 'react'
import type { ClaraProjectLocation } from '@clara/api-contract'
import { useLocationPendingPermissions } from '@/features/chat/use-permissions'
import { isArchivedSession } from '@/features/sessions/session-archive'
import { groupSessionsByMailbox } from '@/features/sessions/session-sections'
import { isSnoozedSession } from '@/features/sessions/session-snooze'
import { sessionRows } from '@/features/sessions/session-subagents'
import { useSessionMailboxSignals } from '@/features/sessions/use-session-mailbox'
import { useActiveSessions, useSessions } from '@/features/sessions/use-sessions'

/** Inbox sessions for a space, newest first, with the data needed to jump to them. */
export function useInboxSessions(
  spaceID: string | null,
  locations: readonly ClaraProjectLocation[] | undefined
) {
  const hasLocation = Boolean(locations?.some((location) => location.linked))
  const sessionsQuery = useSessions(spaceID, '', Boolean(spaceID && hasLocation))
  const activeQuery = useActiveSessions()
  const permissions = useLocationPendingPermissions(locations)
  const permissionsPending = permissions.pending

  const sessions = useMemo(() => sessionRows(sessionsQuery.data?.data ?? []), [sessionsQuery.data])
  const mailboxSessions = useMemo(
    () => sessions.filter((session) => !isArchivedSession(session) && !isSnoozedSession(session)),
    [sessions]
  )
  const { signals, pending: mailboxesPending } = useSessionMailboxSignals(mailboxSessions)
  const awaitingInput = useMemo(
    () => new Set(permissions.requests.map((request) => request.sessionID)),
    [permissions.requests]
  )
  const groups = useMemo(
    () => groupSessionsByMailbox(mailboxSessions, signals, activeQuery.data, awaitingInput),
    [mailboxSessions, signals, activeQuery.data, awaitingInput]
  )

  return {
    inbox: groups.inbox,
    outboxCount: groups.outbox.length,
    top: groups.inbox[0],
    pending:
      sessionsQuery.isPending ||
      activeQuery.isPending ||
      permissionsPending ||
      (mailboxSessions.length > 0 && mailboxesPending),
    isError: sessionsQuery.isError,
  }
}
