import { useMemo } from 'react'
import type { ClaraProjectLocation } from '@clara/api-contract'
import { useLocationPendingPermissions } from '@/features/chat/use-permissions'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { groupThreadsByMailbox } from '@/features/threads/thread-sections'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { threadRows } from '@/features/threads/thread-subagents'
import { useThreadMailboxSignals } from '@/features/threads/use-thread-mailbox'
import { useActiveThreads, useThreads } from '@/features/threads/use-threads'

/** Inbox threads for a space, newest first, with the data needed to jump to them. */
export function useInboxThreads(
  spaceID: string | null,
  locations: readonly ClaraProjectLocation[] | undefined
) {
  const hasLocation = Boolean(locations?.some((location) => location.linked))
  const threadsQuery = useThreads(spaceID, '', Boolean(spaceID && hasLocation))
  const activeQuery = useActiveThreads()
  const permissions = useLocationPendingPermissions(locations)
  const permissionsPending = permissions.pending

  const threads = useMemo(() => threadRows(threadsQuery.data?.data ?? []), [threadsQuery.data])
  const mailboxThreads = useMemo(
    () => threads.filter((thread) => !isArchivedThread(thread) && !isSnoozedThread(thread)),
    [threads]
  )
  const { signals, pending: mailboxesPending } = useThreadMailboxSignals(mailboxThreads)
  const awaitingInput = useMemo(
    () => new Set(permissions.requests.map((request) => request.threadID)),
    [permissions.requests]
  )
  const groups = useMemo(
    () => groupThreadsByMailbox(mailboxThreads, signals, activeQuery.data, awaitingInput),
    [mailboxThreads, signals, activeQuery.data, awaitingInput]
  )

  return {
    inbox: groups.inbox,
    outboxCount: groups.outbox.length,
    top: groups.inbox[0],
    pending:
      threadsQuery.isPending ||
      activeQuery.isPending ||
      permissionsPending ||
      (mailboxThreads.length > 0 && mailboxesPending),
    isError: threadsQuery.isError,
  }
}
