import { useMemo } from 'react'
import type { ClaraSpace, ClaraThread } from '@clara/api-contract'
import { useLocationPendingPermissions } from '@/features/chat/use-permissions'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { groupThreadsByMailbox } from '@/features/threads/thread-sections'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { threadRows } from '@/features/threads/thread-subagents'
import { useThreadMailboxSignals } from '@/features/threads/use-thread-mailbox'
import { useActiveThreads, useThreads } from '@/features/threads/use-threads'

const RECENT_START_THREAD_LIMIT = 3

/** The newest active threads for the start-view card, newest first. */
export function selectRecentStartThreads(threads: readonly ClaraThread[]): ClaraThread[] {
  return [...threads]
    .filter((thread) => !isArchivedThread(thread) && !isSnoozedThread(thread))
    .sort((a, b) => b.time.updated - a.time.updated)
    .slice(0, RECENT_START_THREAD_LIMIT)
}

export function useStartThreads(space: ClaraSpace | null) {
  const locations = useMemo(
    () => (space ? space.projects.flatMap((project) => project.locations) : []),
    [space]
  )
  const enabled = Boolean(space && locations.some((location) => location.linked))
  const threadsQuery = useThreads(space?.id ?? null, '', enabled)
  const activeQuery = useActiveThreads()
  const permissions = useLocationPendingPermissions(locations)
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
  const recent = useMemo(() => selectRecentStartThreads(mailboxThreads), [mailboxThreads])

  return {
    recent,
    outboxCount: groups.outbox.length,
    pending:
      (enabled && threadsQuery.isPending) ||
      activeQuery.isPending ||
      permissions.pending ||
      (mailboxThreads.length > 0 && mailboxesPending),
    isError: threadsQuery.isError,
  }
}
