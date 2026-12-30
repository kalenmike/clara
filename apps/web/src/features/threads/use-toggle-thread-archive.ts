import { useState } from 'react'
import type { ClaraThread } from '@clara/api-contract'
import { toast } from '@clara/ui/components/sonner'
import { requestArchiveCheck } from '@/features/threads/archive-check-store'
import { usePendingArchives } from '@/features/threads/pending-archive'
import { isArchivedThread } from '@/features/threads/thread-archive'
import { useArchiveCheck } from '@/features/threads/use-archive-check'
import { useArchiveThreads } from '@/features/threads/use-archive-threads'
import { useReopenThread } from '@/features/threads/use-threads'

/**
 * Archive an open thread or reopen an archived one. Archiving first checks for
 * unfinished work and asks only when it finds some; otherwise it moves the row
 * at once and only reports a failure. Reopening waits for the hub.
 */
export function useToggleThreadArchive(
  thread: ClaraThread,
  { onArchive }: { /** Runs when the archive actually starts. */ onArchive?: () => void } = {}
) {
  const check = useArchiveCheck()
  const archive = useArchiveThreads()
  const reopen = useReopenThread()
  const [checking, setChecking] = useState(false)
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

    const proceed = () => {
      onArchive?.()
      archive.mutate([thread])
    }
    if (checking) return

    setChecking(true)
    void check(thread).then((findings) => {
      setChecking(false)
      if (findings.length === 0) proceed()
      else requestArchiveCheck({ thread, findings, proceed })
    })
  }

  return {
    archived,
    /** The completion check or an archive job still holds this thread. */
    archiving: archiving || checking,
    pending: reopen.isPending,
    toggle,
  }
}
