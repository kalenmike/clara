import { useInfiniteQuery } from '@tanstack/react-query'
import { useClaraConnection } from '@clara/sdk-react'
import { fetchRetainedRecordsPage } from './retained-records'

/** Read all retained records for one thread, separate from the live transcript query. */
export function useRetainedRecords(threadID: string, enabled: boolean) {
  const { client } = useClaraConnection()
  return useInfiniteQuery({
    queryKey: ['history', 'records', threadID],
    queryFn: ({ pageParam, signal }) =>
      fetchRetainedRecordsPage(client!, threadID, pageParam, signal),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
    enabled: Boolean(client && threadID && enabled),
    staleTime: 10_000,
  })
}
