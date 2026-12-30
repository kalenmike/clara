import { useQuery } from '@tanstack/react-query'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/**
 * Threads that still own background work after their turn settles. The hub
 * reconciles the state from harness snapshots; this query rides the same live
 * invalidation as the active-thread map.
 */
export function useWaitingThreads() {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.waitingThreads,
    queryFn: () => client!.thread.waiting(),
    enabled: Boolean(client),
    refetchInterval: 10_000,
  })
}
