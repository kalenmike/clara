import type { QueryClient } from '@tanstack/react-query'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraThread } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { queryKeys } from '@clara/sdk'
import { isMissingDirectoryError } from '@/features/chat/location-recovery'
import { getThreadInfo } from '@/features/threads/thread-cache'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { isSnoozedThread, unsnoozeMetadata } from '@/features/threads/thread-snooze'

/**
 * Clear the server's archive and snooze markers before an action that
 * re-engages the agent, so the thread returns to its mailbox section.
 * Best effort: the action still runs when the write fails, and the next
 * interaction retries.
 */
export async function clearThreadMailboxOnEngage(
  client: ClaraClient,
  queryClient: QueryClient,
  threadID: string
): Promise<void> {
  let remaining = 'archived or snoozed'
  try {
    const thread = await getThreadInfo(client, queryClient, threadID)
    const archived = isArchivedThread(thread)
    const snoozed = isSnoozedThread(thread)
    if (!archived && !snoozed) return
    remaining = archived && snoozed ? 'archived or snoozed' : archived ? 'archived' : 'snoozed'

    const metadata = snoozed ? unsnoozeMetadata(thread.metadata) : undefined
    await client.thread.update({
      threadID,
      ...(archived ? { archived: false } : {}),
      ...(metadata ? { metadata } : {}),
    })

    let next = archived ? withoutArchive(thread) : thread
    if (metadata) next = { ...next, metadata }
    queryClient.setQueryData(queryKeys.thread(threadID), next)
    void queryClient.invalidateQueries({ queryKey: ['threads'] })
    void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
    void queryClient.invalidateQueries({ queryKey: queryKeys.thread(threadID) })
  } catch (error) {
    // The message send that follows moves a deleted location and retries the
    // write later; warning about the mailbox state here would be misleading.
    if (isMissingDirectoryError(error)) return
    toast.warning(`The thread is still ${remaining}`)
  }
}

/** Drop the archive timestamp without changing any other thread time. */
function withoutArchive(thread: ClaraThread): ClaraThread {
  const time = { ...thread.time }
  delete time.archived
  return { ...thread, time }
}
