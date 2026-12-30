import { useMemo } from 'react'
import type { ClaraSpace, ClaraThread, ClaraThreadWaitingOutput } from '@clara/api-contract'
import { resolveThreadMailbox, type ThreadMailboxSignals } from '@clara/shared-types'
import { threadModeOf } from '@/features/chat/thread-mode'
import { useLocationPendingPermissions } from '@/features/chat/use-permissions'
import { resolveAttentionKind } from '@/features/notifications/attention'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { groupThreadsByMailbox } from '@/features/threads/thread-sections'
import { isSnoozedThread } from '@/features/threads/thread-snooze'
import { resolveThreadStatus, type ThreadStatusKind } from '@/features/threads/thread-status'
import { runningSubagentParentIDs, threadRows } from '@/features/threads/thread-subagents'
import { isThreadUnread } from '@/features/threads/thread-unread'
import { useThreadMailboxSignals } from '@/features/threads/use-thread-mailbox'
import { useActiveThreads, useThreads } from '@/features/threads/use-threads'
import { useWaitingThreads } from '@/features/threads/use-waiting-threads'
import { RECENT_START_LIMIT } from '@/features/start/recent-limit'

/** The newest active threads for the start-view card, newest first. */
export function selectRecentStartThreads(threads: readonly ClaraThread[]): ClaraThread[] {
  return [...threads]
    .filter((thread) => !isArchivedThread(thread) && !isSnoozedThread(thread))
    .sort((a, b) => b.time.updated - a.time.updated)
    .slice(0, RECENT_START_LIMIT)
}

export type StartThreadMark = {
  status: ThreadStatusKind
  unread: boolean
  waiting: boolean
}

/**
 * Resolve the mark a start-view row shows. It follows the sidebar row's rules:
 * drafts are never unread, an Attention thread pulses for its sub-agents, and
 * background work pulses in any section.
 */
export function resolveStartThreadMark(
  thread: ClaraThread,
  input: {
    signals: ReadonlyMap<string, ThreadMailboxSignals>
    running: Readonly<Record<string, unknown>> | undefined
    waiting: ClaraThreadWaitingOutput | undefined
    awaitingInput: ReadonlySet<string>
    runningSubagentParents: ReadonlySet<string>
  }
): StartThreadMark {
  const signals = input.signals.get(thread.id)
  const running = Boolean(input.running?.[thread.id])
  const awaitingInput = input.awaitingInput.has(thread.id)
  const mailbox = resolveThreadMailbox(signals, { running, awaitingInput })

  return {
    status: resolveThreadStatus({
      active: running,
      attention: resolveAttentionKind(signals, threadModeOf(thread).kind, awaitingInput),
    }),
    unread: mailbox !== 'draft' && isThreadUnread(thread),
    waiting:
      Boolean(input.waiting?.[thread.id]) ||
      (mailbox === 'inbox' && input.runningSubagentParents.has(thread.id)),
  }
}

export function useStartThreads(space: ClaraSpace | null) {
  const locations = useMemo(
    () => (space ? space.projects.flatMap((project) => project.locations) : []),
    [space]
  )
  const enabled = Boolean(space && locations.some((location) => location.linked))
  const threadsQuery = useThreads(space?.id ?? null, '', enabled)
  const activeQuery = useActiveThreads()
  const waitingQuery = useWaitingThreads()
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
  // Children are read from the unfiltered list, since `threadRows` drops them.
  const runningSubagentParents = useMemo(
    () => runningSubagentParentIDs(threadsQuery.data?.data ?? [], activeQuery.data),
    [threadsQuery.data, activeQuery.data]
  )
  const recent = useMemo(
    () =>
      selectRecentStartThreads(mailboxThreads).map((thread) => ({
        thread,
        ...resolveStartThreadMark(thread, {
          signals,
          running: activeQuery.data,
          waiting: waitingQuery.data,
          awaitingInput,
          runningSubagentParents,
        }),
      })),
    [
      mailboxThreads,
      signals,
      activeQuery.data,
      waitingQuery.data,
      awaitingInput,
      runningSubagentParents,
    ]
  )

  return {
    recent,
    workingCount: groups.working.length,
    pending:
      (enabled && threadsQuery.isPending) ||
      activeQuery.isPending ||
      permissions.pending ||
      (mailboxThreads.length > 0 && mailboxesPending),
    isError: threadsQuery.isError,
  }
}
