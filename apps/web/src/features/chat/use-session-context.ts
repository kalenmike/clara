import { useQuery } from '@tanstack/react-query'
import { useClaraConnection } from '@clara/sdk-react'

export function useSessionContext(sessionID: string, enabled = true) {
  const { client } = useClaraConnection()
  return useQuery({
    queryKey: ['context', sessionID],
    queryFn: () => client!.session.context({ sessionID }),
    enabled: Boolean(client && sessionID && enabled),
    staleTime: 5_000,
  })
}
