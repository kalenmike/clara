import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { toast } from '@clara/ui/components/sonner'

/**
 * Mark a thread done. The view moves on before the hub answers, and the typed
 * draft is cleared only once the thread is archived, so a failure keeps it.
 * This awaits the job because mutation callbacks stop when the composer unmounts.
 */
export async function finishThread(
  archive: (threads: readonly ClaraThread[]) => Promise<string[]>,
  thread: ClaraThread,
  { onDone, clearDraft }: { onDone: (threadID: string) => void; clearDraft: () => void }
): Promise<void> {
  const archived = archive([thread])
  toast.success('Thread complete', { description: 'Nice work. On to the next one.' })
  onDone(thread.id)
  const failed = await archived
  if (failed.length === 0) clearDraft()
}

/** Remove an empty draft instead of archiving it. */
export function useDeleteEmptyDraft() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (thread: ClaraThread) => client!.thread.remove({ threadID: thread.id }),
    onSuccess: (_result, thread) => {
      void queryClient.invalidateQueries({ queryKey: ['threads'] })
      void queryClient.invalidateQueries({ queryKey: queryKeys.archivedThreadsRoot })
      queryClient.removeQueries({ queryKey: queryKeys.thread(thread.id) })
      queryClient.removeQueries({ queryKey: queryKeys.messages(thread.id) })
      queryClient.removeQueries({ queryKey: queryKeys.threadMailbox(thread.id) })
    },
  })
}
