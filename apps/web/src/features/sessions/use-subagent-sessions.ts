import { useQuery } from '@tanstack/react-query'
import { useClaraConnection } from '@clara/sdk-react'

/** Direct child sessions of one thread, newest first. */
export function useSubagentSessions(parentID: string | null | undefined) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: ['sessions', 'subagents', parentID ?? 'none'],
    queryFn: () => client!.session.list({ parentID: parentID!, order: 'desc', limit: 50 }),
    enabled: Boolean(client && parentID),
  })
}
