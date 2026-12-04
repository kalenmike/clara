import { useMemo } from 'react'
import { useQuery } from '@tanstack/react-query'
import type { ClaraSession } from '@clara/api-contract'
import { useClaraConnection } from '@clara/sdk-react'
import { useAgents } from '@/features/catalog/use-catalog'
import { hasRunningSubagent } from '@/features/sessions/session-subagents'
import { useActiveSessions } from '@/features/sessions/use-sessions'

/** Direct child sessions of one thread, newest first. */
export function useSubagentSessions(parentID: string | null | undefined) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: ['sessions', 'subagents', parentID ?? 'none'],
    queryFn: () => client!.session.list({ parentID: parentID!, order: 'desc', limit: 50 }),
    enabled: Boolean(client && parentID),
  })
}

/**
 * True while a direct sub-agent child of the open thread is running. The
 * parent turn can settle while delegated children still work, so the status
 * line reads this instead of assuming the whole thread is quiet.
 */
export function useRunningSubagents(session: ClaraSession | undefined): boolean {
  const children = useSubagentSessions(session?.id)
  const agents = useAgents(session?.harnessID)
  const active = useActiveSessions()
  return useMemo(
    () => hasRunningSubagent(children.data?.data ?? [], agents.data, active.data),
    [active.data, agents.data, children.data]
  )
}
