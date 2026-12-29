import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { toast } from '@clara/ui/components/sonner'
import type { ClaraThread } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import {
  finishArchiveJob,
  restoreArchiveJobThreads,
  startArchiveJob,
} from '@/features/threads/pending-archive'
import { invalidateThreadAction } from '@/features/threads/thread-action'
import { isArchivedThread } from '@/features/threads/thread-archive'

function showArchiveFailure(count: number): void {
  toast.error(`Unable to archive ${count} ${count === 1 ? 'thread' : 'threads'}. Please try again.`)
}

/**
 * Archive one thread or a selection as one job. The rows move to Archived before
 * the request leaves, and only the threads the hub names as failed come back.
 * Resolves with the IDs that were not archived; it reports them itself.
 */
export async function archiveThreads(
  client: ClaraClient,
  queryClient: QueryClient,
  threads: readonly ClaraThread[]
): Promise<string[]> {
  const threadIDs = threads.filter((thread) => !isArchivedThread(thread)).map(({ id }) => id)
  if (threadIDs.length === 0) return []

  // `getRandomValues` also works on a plain-HTTP LAN origin; `randomUUID` does not.
  const jobID = [...crypto.getRandomValues(new Uint8Array(16))]
    .map((byte) => byte.toString(16).padStart(2, '0'))
    .join('')
  startArchiveJob(jobID, threadIDs)
  let failed: string[]

  try {
    failed = (await client.thread.archiveMany({ jobID, threadIDs })).failed
    if (failed.length > 0) {
      restoreArchiveJobThreads(jobID, failed)
      showArchiveFailure(failed.length)
    }
  } catch {
    // The hub may have archived some threads before the response was lost. The
    // refetch below shows what it recorded.
    failed = threadIDs
    finishArchiveJob(jobID)
    showArchiveFailure(threadIDs.length)
  }

  try {
    // Keep the overlay until the lists agree, so archived rows never flash back.
    await invalidateThreadAction(queryClient, { completed: threadIDs, failed: [] })
  } finally {
    finishArchiveJob(jobID)
  }
  return failed
}

export function useArchiveThreads() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    // An offline browser must fail and restore the rows, not pause the job.
    networkMode: 'always',
    mutationFn: (threads: readonly ClaraThread[]) => archiveThreads(client!, queryClient, threads),
  })
}
