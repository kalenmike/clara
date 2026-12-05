import { useQuery } from '@tanstack/react-query'
import { useClaraConnection } from '@clara/sdk-react'

export function useThreadContext(threadID: string, enabled = true) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: ['context', threadID],
    queryFn: () => client!.thread.context({ threadID }),
    enabled: Boolean(client && threadID && enabled),
    staleTime: 5_000,
  })
}
