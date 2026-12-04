import { useMemo } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { ClaraSession, ClaraSessionActiveOutput } from '@clara/api-contract'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'
import { toast } from 'sonner'
import { useAgents } from '@/features/catalog/use-catalog'
import {
  collectSessionDescendants,
  SESSION_CHILD_PAGE_SIZE,
} from '@/features/sessions/session-descendants'
import { runningSubagents } from '@/features/sessions/session-subagents'
import { useActiveSessions } from '@/features/sessions/use-sessions'

function subagentSessionsKey(parentID: string | null | undefined) {
  return ['sessions', 'subagents', parentID ?? 'none'] as const
}

/** Direct child sessions of one thread, newest first. */
export function useSubagentSessions(parentID: string | null | undefined) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: subagentSessionsKey(parentID),
    queryFn: () => client!.session.list({ parentID: parentID!, order: 'desc', limit: 50 }),
    enabled: Boolean(client && parentID),
  })
}

/**
 * Direct sub-agent children of the open thread that are running. The parent
 * turn can settle while delegated children still work, so the status line
 * reads this instead of assuming the whole thread is quiet.
 */
export function useRunningSubagentSessions(session: ClaraSession | undefined): ClaraSession[] {
  const children = useSubagentSessions(session?.id)
  const agents = useAgents(session?.harnessID)
  const active = useActiveSessions()
  return useMemo(
    () => runningSubagents(children.data?.data ?? [], agents.data, active.data),
    [active.data, agents.data, children.data]
  )
}

/**
 * Stop every running session below one thread. The visible direct children are
 * passed as a fallback so a failed branch query cannot leave them running; the
 * rest of the tree is discovered at click time so nested runs stop too.
 */
export function useInterruptSessionTree(sessionID: string | undefined) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: async (fallbackIDs: readonly string[] = []) => {
      if (!client) throw new Error('Not connected to the hub')
      await queryClient.refetchQueries({ queryKey: queryKeys.activeSessions })
      const active =
        queryClient.getQueryData<ClaraSessionActiveOutput>(queryKeys.activeSessions) ?? {}

      const descendants = sessionID
        ? await collectSessionDescendants(
            (parentID, cursor) =>
              client.session.list({
                parentID,
                archived: false,
                order: 'desc',
                limit: SESSION_CHILD_PAGE_SIZE,
                cursor,
              }),
            sessionID
          )
        : []

      const targets = new Set(fallbackIDs)
      for (const descendant of descendants) {
        if (active[descendant.id]) targets.add(descendant.id)
      }

      const results = await Promise.allSettled(
        [...targets].map((id) => client.session.interrupt({ sessionID: id }))
      )
      if (results.some((result) => result.status === 'rejected')) {
        throw new Error('Could not stop all sub-agents')
      }
    },
    onError: () => {
      toast.error('Could not stop all sub-agents')
    },
    onSettled: () => {
      void queryClient.invalidateQueries({ queryKey: queryKeys.activeSessions })
      void queryClient.invalidateQueries({ queryKey: subagentSessionsKey(sessionID) })
    },
  })
}
