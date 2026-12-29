import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import { describeConnectionError, queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { toast } from '@clara/ui/components/sonner'
import { pathBasename } from '@/lib/path'

export type MoveThreadInput = {
  threadID: string
  directory: string
}

/**
 * Every cache that can change when a thread moves to another directory. Catalog
 * entries are keyed by harness and directory, so the old rows must refetch.
 */
export function moveThreadInvalidationKeys(threadID: string): readonly (readonly unknown[])[] {
  return [
    ['threads'],
    queryKeys.archivedThreadsRoot,
    queryKeys.thread(threadID),
    queryKeys.messages(threadID),
    queryKeys.threadInbox(threadID),
    queryKeys.threadMailbox(threadID),
    ['thread-modes', threadID],
    queryKeys.spaces,
    queryKeys.archivedSpaces,
    ['agents'],
    ['models'],
    ['providers'],
    ['commands'],
    ['skills'],
    ['references'],
    ['vcs'],
    ['git'],
  ]
}

/** Invalidate every query affected by a thread moving directories. */
export function invalidateMovedThread(queryClient: QueryClient, threadID: string): void {
  for (const queryKey of moveThreadInvalidationKeys(threadID)) {
    void queryClient.invalidateQueries({ queryKey })
  }
}

export function useMoveThread() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({ threadID, directory }: MoveThreadInput) =>
      client!.thread.move({ threadID, directory }),
    onSuccess: (_result, { threadID, directory }) => {
      invalidateMovedThread(queryClient, threadID)
      const name = pathBasename(directory) || directory
      toast.success('Thread moved', {
        description: `This thread now runs in ${name}.`,
      })
    },
    onError: (cause) => {
      toast.error('Could not move the thread', {
        description: describeConnectionError(cause),
      })
    },
  })
}
