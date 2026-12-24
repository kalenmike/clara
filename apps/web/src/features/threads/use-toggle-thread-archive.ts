import type { ClaraThread } from '@clara/api-contract'
import { toast } from 'sonner'
import { usePendingArchives } from '@/features/threads/pending-archive'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { useArchiveThread, useReopenThread } from '@/features/threads/use-threads'

/** Archive an open thread or reopen an archived one, with the matching toast. */
export function useToggleThreadArchive(thread: ClaraThread) {
  const archive = useArchiveThread(thread.id)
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

    archive.mutate(true, {
      onSuccess: () => toast.success('Thread archived'),
      onError: () => toast.error('Could not archive the thread'),
    })
  }

  return {
    archived,
    /** A bulk archive job still holds this thread. */
    archiving,
    pending: archive.isPending || reopen.isPending,
    toggle,
  }
}
