import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraThread, ClaraThreadActiveOutput } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { toast } from '@clara/ui/components/sonner'
import {
  collectThreadDescendants,
  THREAD_CHILD_PAGE_SIZE,
} from '@/features/threads/thread-descendants'
import { runningSubagents } from '@/features/threads/thread-subagents'
import { useActiveThreads } from '@/features/threads/use-threads'

function subagentThreadsKey(parentID: string | null | undefined) {
  return ['threads', 'subagents', parentID ?? 'none'] as const
}

/** Direct child threads of one thread, newest first. */
export function useSubagentThreads(parentID: string | null | undefined) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: subagentThreadsKey(parentID),
    queryFn: () => client!.thread.list({ parentID: parentID!, order: 'desc', limit: 50 }),
    enabled: Boolean(client && parentID),
  })
}

/**
 * Direct sub-agent children of the open thread that are running. The parent
 * turn can settle while delegated children still work, so the stop button
 * and the running bar read this instead of assuming the whole thread is quiet.
 */
export function useRunningSubagentThreads(thread: ClaraThread | undefined): ClaraThread[] {
  const children = useSubagentThreads(thread?.id)
  const active = useActiveThreads()
  return useMemo(
    () => runningSubagents(children.data?.data ?? [], active.data),
    [active.data, children.data]
  )
}

/**
 * Stop every running thread below one thread. The visible direct children are
 * passed as a fallback so a failed branch query cannot leave them running; the
 * rest of the tree is discovered at click time so nested runs stop too.
 */
export function useInterruptThreadTree(threadID: string | undefined) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (fallbackIDs: readonly string[] = []) => {
      if (!client) throw new Error('Not connected to the hub')
      await queryClient.refetchQueries({ queryKey: queryKeys.activeThreads })
      const active =
        queryClient.getQueryData<ClaraThreadActiveOutput>(queryKeys.activeThreads) ?? {}

      const descendants = threadID
        ? await collectThreadDescendants(
            (parentID, cursor) =>
              client.thread.list({
                parentID,
                archived: false,
                order: 'desc',
                limit: THREAD_CHILD_PAGE_SIZE,
                cursor,
              }),
            threadID
          )
        : []

      const targets = new Set(fallbackIDs)
      for (const descendant of descendants) {
        if (active[descendant.id]) targets.add(descendant.id)
      }

      const results = await Promise.allSettled(
        [...targets].map((id) => client.thread.interrupt({ threadID: id }))
      )
      if (results.some((result) => result.status === 'rejected')) {
        throw new Error('Could not stop all sub-agents')
      }
    },
    onError: () => {
      toast.error('Could not stop all sub-agents')
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.activeThreads })
      void queryClient.invalidateQueries({ queryKey: subagentThreadsKey(threadID) })
    },
  })
}
