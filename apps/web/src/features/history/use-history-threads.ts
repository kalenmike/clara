import { useQuery } from '@tanstack/react-query'
import { queryKeys } from '@clara/sdk'
import { useClaraConnection } from '@clara/sdk-react'

/** List hub-captured threads without contacting an adapter. */
export function useHistoryThreads() {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: queryKeys.historyThreads(),
    queryFn: () => client!.history.threads(),
    enabled: Boolean(client),
    staleTime: 10_000,
  })
}

/** Find one hub history entry, usually to open saved work while an adapter is offline. */
export function useHistoryThreadLookup(threadID: string | null, enabled: boolean) {
  const { client } = useClaraConnection()
  const query = useQuery({
    queryKey: queryKeys.historyThreads(),
    queryFn: () => client!.history.threads(),
    enabled: Boolean(client && enabled),
    staleTime: 10_000,
  })
  const thread =
    threadID && query.data ? query.data.data.find((item) => item.threadID === threadID) : undefined
  return { thread, loading: Boolean(enabled && query.isLoading) }
}
