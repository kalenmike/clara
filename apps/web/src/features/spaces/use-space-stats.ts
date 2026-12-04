import { useQuery } from '@tanstack/react-query'
import { SPACE_STATS_LIMIT, summarizeSpaceSessions } from '@/features/spaces/space-stats'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/**
 * Session totals for one space. The server returns archived and
 * non-archived sessions when `archived` is omitted, so one request is enough.
 * Spaces that span harnesses also carry per-harness statuses so partial
 * answers stay distinguishable from complete ones.
 */
export function useSpaceStats(spaceID: string | null, enabled = true) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.spaceStats(spaceID),
    queryFn: async () => {
      const response = await client!.session.list({
        space: spaceID ?? undefined,
        limit: SPACE_STATS_LIMIT,
      })
      return summarizeSpaceSessions(response.data, response.harnesses ?? [])
    },
    enabled: Boolean(client) && Boolean(spaceID) && enabled,
    staleTime: 30_000,
  })
}
