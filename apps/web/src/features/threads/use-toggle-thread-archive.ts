import type { ClaraThread } from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
import { usePendingArchives } from '@/features/threads/pending-archive'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { useArchiveThreads } from '@/features/threads/use-archive-threads'
import { useReopenThread } from '@/features/threads/use-threads'

/**
 * Archive an open thread or reopen an archived one. Archiving moves the row at
 * once and only reports a failure; reopening waits for the hub.
 */
export function useToggleThreadArchive(thread: ClaraThread) {
  const archive = useArchiveThreads()
  const reopen = useReopenThread()
  const archiving = usePendingArchives().has(thread.id)
  const archived = isArchivedThread(thread)

  const toggle = () => {
    if (archived) {
      reopen.mutate(
        { thread },
        {
          onSuccess: () => toast.success('Thread reopened'),
          onError: () => toast.error('Could not reopen the thread'),
        }
      )
      return
    }

    archive.mutate([thread])
  }

  return {
    archived,
    /** An archive job still holds this thread. */
    archiving,
    pending: reopen.isPending,
    toggle,
  }
}
