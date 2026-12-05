import type { ClaraThread } from '@clara/api-contract'
import { usePendingPermissions } from '@/features/chat/use-permissions'
import { threadModeOf } from '@/features/chat/thread-mode'
import { resolveAttentionKind } from '@/features/notifications/attention'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { resolveThreadStatus, type ThreadStatusKind } from '@/features/threads/thread-status'
import { useThreadMailboxSignals } from '@/features/threads/use-thread-mailbox'
import { useActiveThreads } from '@/features/threads/use-threads'

/**
 * The composer tab's status mark. It reads the same active map, mailbox
 * signals, and pending permissions as the sidebar row, so a tab and its
 * sidebar entry cannot disagree about a running, blocked, failed, or finished
 * thread.
 */
export function useComposerTabStatus(thread: ClaraThread | undefined): ThreadStatusKind {
  const activeQuery = useActiveThreads()
  const { signals } = useThreadMailboxSignals(thread ? [thread] : [])
  const permissions = usePendingPermissions(thread?.location.directory, thread?.harnessID, {
    enabled: Boolean(thread),
  })

  const awaitingInput = Boolean(
    thread && (permissions.data ?? []).some((request) => request.threadID === thread.id)
  )
  const attention = resolveAttentionKind(
    thread ? signals.get(thread.id) : undefined,
    threadModeOf(thread).kind,
    awaitingInput
  )

  return resolveThreadStatus({
    active: Boolean(thread && activeQuery.data?.[thread.id]),
    attention: thread && !isArchivedThread(thread) ? attention : null,
  })
}
