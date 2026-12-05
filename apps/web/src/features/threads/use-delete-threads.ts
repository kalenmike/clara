import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { ClaraThread } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import {
  THREAD_ACTION_CONCURRENCY,
  describeFailedThreads,
  describeThreadActionOutcome,
  invalidateThreadAction,
  runThreadAction,
  type ThreadActionOutcomeCopy,
  type ThreadActionResult,
} from './thread-action'

export type DeleteThreadsResult = {
  deleted: string[]
  failed: ThreadActionResult['failed']
}

export const THREAD_DELETE_CONCURRENCY = THREAD_ACTION_CONCURRENCY

/** Delete threads with four concurrent writes and keep per-thread results. */
export async function deleteThreads(
  client: ClaraClient,
  threads: readonly ClaraThread[]
): Promise<DeleteThreadsResult> {
  const result = await runThreadAction(client, 'delete', threads)
  return { deleted: result.completed, failed: result.failed }
}

/** Invalidate the list once and each successfully deleted thread's query. */
export async function invalidateDeletedThreads(
  queryClient: QueryClient,
  result: DeleteThreadsResult
): Promise<void> {
  await invalidateThreadAction(queryClient, {
    completed: result.deleted,
    failed: result.failed,
  })
}

export { describeFailedThreads }

export type DeleteOutcomeCopy = ThreadActionOutcomeCopy

/** Build the result toast copy, or null when nothing was attempted. */
export function describeDeleteOutcome(result: DeleteThreadsResult): DeleteOutcomeCopy | null {
  return describeThreadActionOutcome('delete', {
    completed: result.deleted,
    failed: result.failed,
  })
}

export function useDeleteThreads() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (threads: readonly ClaraThread[]) => {
      const result = await deleteThreads(client!, threads)
      await invalidateDeletedThreads(queryClient, result)
      return result
    },
  })
}
