import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/** Inbox and Outbox sessions for one space across its projects, locations, and harnesses. */
export function useActivitySessions(spaceID: string | null) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const queryKey = queryKeys.activitySpaceSessions(spaceID)
  const activity = useQuery({
    queryKey,
    queryFn: () => client!.activity.sessions({ space: spaceID! }),
    enabled: Boolean(client) && Boolean(spaceID),
    refetchInterval: 10_000,
  })
  const refresh = useMutation({
    mutationFn: () => client!.activity.sessions({ space: spaceID!, refresh: true }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data)
    },
  })

  return { ...activity, refresh }
}
