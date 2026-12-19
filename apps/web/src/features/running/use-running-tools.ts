import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/** In-flight commands and tools for the pinned Spaces, kept live with harness events. */
export function useRunningTools(spaceIDs: readonly string[], enabled = true) {
  const { client } = useClaraConnection()
  const queryClient = useQueryClient()
  const queryKey = queryKeys.runningTools(spaceIDs)
  const running = useQuery({
    queryKey,
    queryFn: () => client!.activity.runningTools({ spaces: spaceIDs }),
    enabled: Boolean(client) && enabled && spaceIDs.length > 0,
    refetchInterval: 10_000,
  })
  const refresh = useMutation({
    mutationFn: () => client!.activity.runningTools({ spaces: spaceIDs, refresh: true }),
    onSuccess: (data) => {
      queryClient.setQueryData(queryKey, data)
    },
  })

  return { ...running, refresh }
}
