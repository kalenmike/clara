import { useMutation, useQueryClient } from '@tanstack/react-query'
import type { QueryClient } from '@tanstack/react-query'
import type { ClaraSession } from '@clara/api-contract'
import type { ClaraClient } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import {
  SESSION_ACTION_CONCURRENCY,
  describeFailedSessions,
  describeSessionActionOutcome,
  invalidateSessionAction,
  runSessionAction,
  type SessionActionOutcomeCopy,
  type SessionActionResult,
} from './session-action'

export type DeleteSessionsResult = {
  deleted: string[]
  failed: SessionActionResult['failed']
}

export const SESSION_DELETE_CONCURRENCY = SESSION_ACTION_CONCURRENCY

/** Delete sessions with four concurrent writes and keep per-session results. */
export async function deleteSessions(
  client: ClaraClient,
  sessions: readonly ClaraSession[]
): Promise<DeleteSessionsResult> {
  const result = await runSessionAction(client, 'delete', sessions)
  return { deleted: result.completed, failed: result.failed }
}

/** Invalidate the list once and each successfully deleted session's query. */
export async function invalidateDeletedSessions(
  queryClient: QueryClient,
  result: DeleteSessionsResult
): Promise<void> {
  await invalidateSessionAction(queryClient, {
    completed: result.deleted,
    failed: result.failed,
  })
}

export { describeFailedSessions }

export type DeleteOutcomeCopy = SessionActionOutcomeCopy

/** Build the result toast copy, or null when nothing was attempted. */
export function describeDeleteOutcome(
  result: DeleteSessionsResult,
  wording: { lowerSingular: string; lowerPlural: string }
): DeleteOutcomeCopy | null {
  return describeSessionActionOutcome(
    'delete',
    { completed: result.deleted, failed: result.failed },
    wording
  )
}

export function useDeleteSessions() {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (sessions: readonly ClaraSession[]) => {
      const result = await deleteSessions(client!, sessions)
      await invalidateDeletedSessions(queryClient, result)
      return result
    },
  })
}
